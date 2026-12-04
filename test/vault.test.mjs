// Run: npm test
import assert from 'node:assert';
import {
  createVault, exportKey, importKey, newRecoveryCode, normalizeRecoveryCode, seal, setPassword,
  unlockWithPassword, unlockWithRecovery, unseal,
} from '../dist/vault.js';

const accounts = [{ name: 'GitHub', secret: 'JBSWY3DPEHPK3PXP' }];
const { vault, key, recoveryCode } = await createVault('rahasia123', accounts);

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
console.log('vault ok');
