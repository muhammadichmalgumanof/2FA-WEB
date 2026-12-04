// Run: npm test
import assert from 'node:assert';
import {
  addPassword, addTouchId, BackupFormatError, createBackup, createVault, openBackup, exportKey, importKey, newRecoveryCode, normalizeRecoveryCode, removeTouchId, seal,
  setPassword, unlockWithPassword, unlockWithRecovery, unlockWithTouchId, unseal,
} from '../dist/vault.js';

const accounts = [{ name: 'GitHub', secret: 'JBSWY3DPEHPK3PXP' }];
const created = await createVault(accounts);
const key = created.key;
// A new vault has no way to be opened until a password or Touch ID is added.
await assert.rejects(unlockWithPassword('rahasia123', created.vault));
await assert.rejects(unlockWithRecovery('AAAA', created.vault));
const { vault, recoveryCode } = await addPassword(created.vault, key, 'rahasia123');

// Recovery code: 32 base32 characters in 8 groups of 4, different every time.
assert.match(recoveryCode, /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
assert.notEqual(newRecoveryCode(), newRecoveryCode());
assert.equal(normalizeRecoveryCode(' abcd-ef23 '), 'ABCDEF23');
assert.equal(normalizeRecoveryCode('2O1B-0I8Z'), '2OIBOIBZ');

// The stored vault must not contain the secret, the password or the recovery code.
const stored = JSON.stringify(vault);
for (const s of ['JBSWY3DPEHPK3PXP', 'rahasia123', normalizeRecoveryCode(recoveryCode)]) {
  assert.ok(!stored.includes(s), s + ' must not be stored');
}
assert.equal(vault.iterations, 600000);

// Password: right one opens, wrong one is rejected.
assert.deepEqual((await unlockWithPassword('rahasia123', vault)).value, accounts);
await assert.rejects(unlockWithPassword('salah', vault));

// Recovery code: opens even when typed in lowercase without dashes. A wrong code is rejected.
assert.deepEqual((await unlockWithRecovery(normalizeRecoveryCode(recoveryCode).toLowerCase(), vault)).value, accounts);
await assert.rejects(unlockWithRecovery('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', vault));

// Forgotten password: open with the recovery code, set a new password.
const recovered = await unlockWithRecovery(recoveryCode, vault);
const reset = await setPassword(vault, recovered.key, 'barubaru1');
await assert.rejects(unlockWithPassword('rahasia123', reset));
assert.deepEqual((await unlockWithPassword('barubaru1', reset)).value, accounts);
assert.deepEqual((await unlockWithRecovery(recoveryCode, reset)).value, accounts, 'recovery code still works');

// The key survives the round trip through session storage.
const restored = await importKey(await exportKey(key));
assert.deepEqual(await unseal(restored, vault), accounts);

// Re-sealing uses a fresh IV and keeps both ways to open the vault working.
const resealed = await seal(key, vault, [...accounts, { name: 'B', secret: 'GEZDGNBV' }]);
assert.notEqual(resealed.iv, vault.iv);
assert.equal((await unlockWithPassword('rahasia123', resealed)).value.length, 2);
assert.equal((await unlockWithRecovery(recoveryCode, resealed)).value.length, 2);

// Tampered data is rejected by the AES-GCM tag.
const bytes = Buffer.from(vault.data, 'base64');
bytes[0] ^= 1;
await assert.rejects(unseal(key, { ...vault, data: bytes.toString('base64') }));

// Touch ID: a PRF output wraps a third copy of the data key.
const prf = crypto.getRandomValues(new Uint8Array(32));
const withTouch = await addTouchId(vault, key, 'cred-id', 'prf-salt', prf);
assert.ok(!JSON.stringify(withTouch).includes(Buffer.from(prf).toString('base64')), 'PRF output not stored');
assert.deepEqual((await unlockWithTouchId(withTouch, prf)).value, accounts);
await assert.rejects(unlockWithTouchId(withTouch, crypto.getRandomValues(new Uint8Array(32))));
await assert.rejects(unlockWithTouchId(vault, prf), 'no Touch ID set up');
// Saving accounts and changing the password keep Touch ID working.
const touchResealed = await setPassword(await seal(key, withTouch, []), key, 'lainlain1');
assert.deepEqual((await unlockWithTouchId(touchResealed, prf)).value, []);
// Touch ID only, no password: opens with Touch ID, cannot be turned off.
const touchOnly = await addTouchId(created.vault, key, 'cred-id', 'prf-salt', prf);
assert.deepEqual((await unlockWithTouchId(touchOnly, prf)).value, accounts);
assert.throws(() => removeTouchId(touchOnly), /password/);
// Adding a backup password later gives a recovery code, and all three ways work.
const backup = await addPassword(touchOnly, key, 'cadangan1');
assert.match(backup.recoveryCode, /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
assert.deepEqual((await unlockWithTouchId(backup.vault, prf)).value, accounts);
assert.deepEqual((await unlockWithPassword('cadangan1', backup.vault)).value, accounts);
assert.deepEqual((await unlockWithRecovery(backup.recoveryCode, backup.vault)).value, accounts);
// Turning it off removes it, and the password still works.
const off = removeTouchId(withTouch);
assert.equal(off.touchId, undefined);
assert.deepEqual((await unlockWithPassword('rahasia123', off)).value, accounts);

// A vault whose iteration count was lowered on disk is refused, both to open and to take a new password.
const downgraded = { ...vault, iterations: 1 };
await assert.rejects(unlockWithPassword('rahasia123', downgraded), /minimum/);
await assert.rejects(unlockWithRecovery(recoveryCode, downgraded), /minimum/);
await assert.rejects(setPassword(downgraded, key, 'barubarubaru'), /minimum/);
await assert.rejects(addPassword({ ...withTouch, iterations: 1 }, key, 'barubarubaru'), /minimum/);

// Backup file: opens with its own password, independent of the vault.
const backupFile = await createBackup('backuppassword', accounts);
const backupJson = JSON.stringify(backupFile);
assert.ok(!backupJson.includes('JBSWY3DPEHPK3PXP') && !backupJson.includes('backuppassword'));
assert.deepEqual(await openBackup('backuppassword', JSON.parse(backupJson)), accounts);
// Wrong password is a plain error. A wrong or weakened file is a BackupFormatError.
await assert.rejects(openBackup('salahsalahsalah', backupFile), (e) => !(e instanceof BackupFormatError));
for (const bad of [null, {}, { ...backupFile, format: 'x' }, { ...backupFile, version: 2 }, { ...backupFile, data: '' },
  { ...backupFile, iterations: '600000' }, { ...backupFile, salt: '%%%' }]) {
  await assert.rejects(openBackup('backuppassword', bad), BackupFormatError);
}
await assert.rejects(openBackup('backuppassword', { ...backupFile, iterations: 1 }), /lemah/);
// Tampered data is rejected.
const tamperedBytes = Buffer.from(backupFile.data, 'base64');
tamperedBytes[0] ^= 1;
await assert.rejects(openBackup('backuppassword', { ...backupFile, data: tamperedBytes.toString('base64') }));
console.log('vault ok');
