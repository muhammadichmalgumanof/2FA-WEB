/**
 * Encryption for the stored accounts.
 * The accounts are sealed with a random data key (AES-256-GCM).
 * The data key is stored in up to three wrapped copies, one per way to open the vault.
 * Touch ID wraps it with a key from a passkey's PRF output.
 * The password and the recovery code wrap it with keys derived by PBKDF2-SHA256.
 * The password and the recovery code are always added together.
 * So a forgotten password can be replaced without losing the accounts.
 * At least one of Touch ID or the password must exist, or the vault could never be opened again.
 */

/** OWASP 2023 recommendation for PBKDF2-HMAC-SHA256. */
const ITERATIONS = 600_000;

/** The data key, encrypted with a key derived from one secret. All binary fields are base64. */
export interface Wrapped {
  salt: string;
  iv: string;
  data: string;
}

/**
 * The data key wrapped by a key from a passkey's PRF output (Touch ID).
 * No PBKDF2 salt is needed, because the PRF output is already a random 32-byte secret.
 */
export interface TouchIdWrap {
  credId: string;
  prfSalt: string;
  iv: string;
  data: string;
}

/** What is kept in chrome.storage.local. */
export interface Vault {
  iterations: number;
  password?: Wrapped;
  recovery?: Wrapped;
  touchId?: TouchIdWrap;
  iv: string;
  data: string;
}

export function toB64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

export function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A new recovery code: 160 random bits as 32 base32 characters, in groups of 4. */
export function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  const chars = bits.match(/.{5}/g)!.map((b) => BASE32[parseInt(b, 2)]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/**
 * Ignores case, dashes and spaces, so the code can be typed loosely.
 * Base32 has no 0, 1 or 8. Those are read as O, I and B, which look alike on paper.
 */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/8/g, 'B').replace(/[^A-Z2-7]/g, '');
}

async function deriveWrapKey(secret: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Turns a PRF output into a wrapping key with HKDF-SHA256, so the raw PRF bytes are never used as a key directly. */
async function prfWrapKey(prfOutput: BufferSource): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('2fa-web touch id') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function wrapWith(kek: CryptoKey, dataKey: CryptoKey): Promise<{ iv: string; data: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = await crypto.subtle.exportKey('raw', dataKey);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, raw));
  return { iv: toB64(iv), data: toB64(data) };
}

/** Throws when the wrapping key is wrong, because the AES-GCM tag does not match. */
async function unwrapWith(kek: CryptoKey, w: { iv: string; data: string }): Promise<CryptoKey> {
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(w.iv) }, kek, fromB64(w.data));
  return importKey(toB64(new Uint8Array(raw)));
}

async function wrap(dataKey: CryptoKey, secret: string, iterations: number): Promise<Wrapped> {
  if (iterations < ITERATIONS) throw new Error('Vault iteration count is below the minimum');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const kek = await deriveWrapKey(secret, salt, iterations);
  return { salt: toB64(salt), ...await wrapWith(kek, dataKey) };
}

/**
 * The iteration count comes from storage and is not covered by the AES-GCM tag.
 * Without a floor, anyone able to edit the stored vault could lower it.
 * The next password would then be wrapped with a weak key that is easy to brute-force offline.
 * So wrap() refuses a low count too, even when the vault was opened another way, such as Touch ID.
 */
async function unwrap(w: Wrapped, secret: string, iterations: number): Promise<CryptoKey> {
  if (iterations < ITERATIONS) throw new Error('Vault iteration count is below the minimum');
  return unwrapWith(await deriveWrapKey(secret, fromB64(w.salt), iterations), w);
}

/** Encrypts the accounts with the data key. A fresh IV is used every time, as AES-GCM requires. */
export async function seal(key: CryptoKey, vault: Vault, value: unknown): Promise<Vault> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return { ...vault, iv: toB64(iv), data: toB64(data) };
}

/** Decrypts the accounts. Throws when the key is wrong or the data was tampered with. */
export async function unseal(key: CryptoKey, vault: Vault): Promise<unknown> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(vault.iv) }, key, fromB64(vault.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * Creates a new vault with a fresh data key.
 * It has no way to be opened yet. Call addPassword() or addTouchId() before storing it.
 */
export async function createVault(value: unknown): Promise<{ vault: Vault; key: CryptoKey }> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  return { vault: await seal(key, { iterations: ITERATIONS, iv: '', data: '' }, value), key };
}

/**
 * Adds a password together with a new recovery code.
 * The recovery code is returned once and never stored.
 */
export async function addPassword(vault: Vault, key: CryptoKey, password: string):
  Promise<{ vault: Vault; recoveryCode: string }> {
  const recoveryCode = newRecoveryCode();
  return {
    vault: {
      ...vault,
      password: await wrap(key, password, vault.iterations),
      recovery: await wrap(key, normalizeRecoveryCode(recoveryCode), vault.iterations),
    },
    recoveryCode,
  };
}

/** Opens a vault with the password. Throws when the password is wrong or none is set. */
export async function unlockWithPassword(password: string, vault: Vault): Promise<{ key: CryptoKey; value: unknown }> {
  if (!vault.password) throw new Error('No password is set');
  const key = await unwrap(vault.password, password, vault.iterations);
  return { key, value: await unseal(key, vault) };
}

/** Opens a vault with the recovery code. Throws when the code is wrong or none is set. */
export async function unlockWithRecovery(code: string, vault: Vault): Promise<{ key: CryptoKey; value: unknown }> {
  if (!vault.recovery) throw new Error('No recovery code is set');
  const key = await unwrap(vault.recovery, normalizeRecoveryCode(code), vault.iterations);
  return { key, value: await unseal(key, vault) };
}

/** Replaces the password. The accounts and the recovery code stay the same. */
export async function setPassword(vault: Vault, key: CryptoKey, newPassword: string): Promise<Vault> {
  return { ...vault, password: await wrap(key, newPassword, vault.iterations) };
}

/** Adds Touch ID as a way to open the vault. Replaces any earlier Touch ID setup. */
export async function addTouchId(vault: Vault, key: CryptoKey, credId: string, prfSalt: string,
  prfOutput: BufferSource): Promise<Vault> {
  return { ...vault, touchId: { credId, prfSalt, ...await wrapWith(await prfWrapKey(prfOutput), key) } };
}

/** Opens a vault with the PRF output of the Touch ID passkey. Throws when it does not match. */
export async function unlockWithTouchId(vault: Vault, prfOutput: BufferSource): Promise<{ key: CryptoKey; value: unknown }> {
  if (!vault.touchId) throw new Error('Touch ID is not set up');
  const key = await unwrapWith(await prfWrapKey(prfOutput), vault.touchId);
  return { key, value: await unseal(key, vault) };
}

/** Removes Touch ID. Refused when there is no password, because nothing could open the vault afterwards. */
export function removeTouchId(vault: Vault): Vault {
  if (!vault.password) throw new Error('Set a password before turning Touch ID off');
  const { touchId: _removed, ...rest } = vault;
  return rest;
}

/**
 * A backup file: the accounts sealed with a key from a backup password.
 * It is independent of the vault, Touch ID and the extension ID, so it can be restored anywhere.
 */
export interface Backup {
  format: '2fa-web-backup';
  version: 1;
  iterations: number;
  salt: string;
  iv: string;
  data: string;
}

export async function createBackup(password: string, value: unknown): Promise<Backup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveWrapKey(password, salt, ITERATIONS);
  const data = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  return { format: '2fa-web-backup', version: 1, iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
}

/** Thrown when a file is not a usable backup. The message is shown to the user. */
export class BackupFormatError extends Error {}

/**
 * Opens a backup file. The file comes from outside, so every field is checked before use.
 * Throws BackupFormatError for a wrong file, and a plain Error for a wrong password.
 */
export async function openBackup(password: string, file: unknown): Promise<unknown> {
  const b = file as Partial<Backup> | null;
  const isText = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (!b || b.format !== '2fa-web-backup' || b.version !== 1 || !isText(b.salt) || !isText(b.iv) || !isText(b.data)
    || typeof b.iterations !== 'number') {
    throw new BackupFormatError('File ini bukan backup 2FA-WEB.');
  }
  /* Same downgrade guard as the vault: a low count would make the password easy to brute-force. */
  if (b.iterations < ITERATIONS) throw new BackupFormatError('Backup ini memakai pengaturan enkripsi yang terlalu lemah.');
  let salt, iv, data;
  try {
    [salt, iv, data] = [fromB64(b.salt!), fromB64(b.iv!), fromB64(b.data!)];
  } catch {
    throw new BackupFormatError('File backup rusak.');
  }
  const key = await deriveWrapKey(password, salt, b.iterations);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return JSON.parse(new TextDecoder().decode(plain));
}

export async function exportKey(key: CryptoKey): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importKey(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(b64), 'AES-GCM', true, ['encrypt', 'decrypt']);
}
