/**
 * Password-based encryption for the stored accounts, with a recovery code.
 * The accounts are sealed with a random data key (AES-256-GCM).
 * The data key is stored twice, each copy wrapped by a key derived from a secret with PBKDF2-SHA256.
 * One copy opens with the password. The other opens with the recovery code.
 * So a forgotten password can be replaced without losing the accounts.
 */

/** OWASP 2023 recommendation for PBKDF2-HMAC-SHA256. */
const ITERATIONS = 600_000;

/** The data key, encrypted with a key derived from one secret. All binary fields are base64. */
export interface Wrapped {
  salt: string;
  iv: string;
  data: string;
}

/** What is kept in chrome.storage.local. */
export interface Vault {
  iterations: number;
  password: Wrapped;
  recovery: Wrapped;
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

async function wrap(dataKey: CryptoKey, secret: string, iterations: number): Promise<Wrapped> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await deriveWrapKey(secret, salt, iterations);
  const raw = await crypto.subtle.exportKey('raw', dataKey);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, raw));
  return { salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
}

/** Throws when the secret is wrong, because the AES-GCM tag does not match. */
async function unwrap(w: Wrapped, secret: string, iterations: number): Promise<CryptoKey> {
  const kek = await deriveWrapKey(secret, fromB64(w.salt), iterations);
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(w.iv) }, kek, fromB64(w.data));
  return importKey(toB64(new Uint8Array(raw)));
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

/** Creates a new vault. The recovery code is returned once and never stored. */
export async function createVault(password: string, value: unknown):
  Promise<{ vault: Vault; key: CryptoKey; recoveryCode: string }> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const recoveryCode = newRecoveryCode();
  const empty: Vault = {
    iterations: ITERATIONS,
    password: await wrap(key, password, ITERATIONS),
    recovery: await wrap(key, normalizeRecoveryCode(recoveryCode), ITERATIONS),
    iv: '',
    data: '',
  };
  return { vault: await seal(key, empty, value), key, recoveryCode };
}

/** Opens a vault with the password. Throws when the password is wrong. */
export async function unlockWithPassword(password: string, vault: Vault): Promise<{ key: CryptoKey; value: unknown }> {
  const key = await unwrap(vault.password, password, vault.iterations);
  return { key, value: await unseal(key, vault) };
}

/** Opens a vault with the recovery code. Throws when the code is wrong. */
export async function unlockWithRecovery(code: string, vault: Vault): Promise<{ key: CryptoKey; value: unknown }> {
  const key = await unwrap(vault.recovery, normalizeRecoveryCode(code), vault.iterations);
  return { key, value: await unseal(key, vault) };
}

/** Replaces the password. The accounts and the recovery code stay the same. */
export async function setPassword(vault: Vault, key: CryptoKey, newPassword: string): Promise<Vault> {
  return { ...vault, password: await wrap(key, newPassword, vault.iterations) };
}

export async function exportKey(key: CryptoKey): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importKey(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(b64), 'AES-GCM', true, ['encrypt', 'decrypt']);
}
