import { base32Decode, parseOtpauth, totp } from './totp.js';
import { getPrf, registerTouchId } from './touchid.js';
import {
  addPassword, addTouchId, createVault, exportKey, importKey, removeTouchId, seal, setPassword, unlockWithPassword,
  unlockWithRecovery, unlockWithTouchId, unseal, type Vault,
} from './vault.js';

interface Account {
  name: string;
  secret: string;
}

/*
 * Accounts live encrypted in chrome.storage.local under "vault".
 * The unlocked AES key lives in chrome.storage.session, which is memory only and cleared when the browser closes.
 * So Touch ID or the password is asked once per browser session, not on every popup opening.
 */
// ponytail: no auto-lock timer; lock manually or close the browser. Add chrome.alarms if an idle timeout is needed.
let key: CryptoKey | null = null;
let vault: Vault | null = null;
let accounts: Account[] = [];

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const listEl = el<HTMLUListElement>('list');
const timerEl = el<HTMLSpanElement>('timer');
const formEl = el<HTMLFormElement>('add');

const SECTIONS = ['setup', 'recovery', 'unlock', 'reset', 'setpass', 'main'] as const;

/** Applies to new passwords only. Existing shorter passwords still open the vault. */
const MIN_PASSWORD_LENGTH = 12;

function show(section: typeof SECTIONS[number]): void {
  for (const id of SECTIONS) el(id).hidden = id !== section;
  const hasTouchId = !!vault?.touchId;
  const hasPassword = !!vault?.password;
  el('touchid-unlock').hidden = !hasTouchId;
  el('touchid-enable').hidden = hasTouchId;
  el('touchid-on').hidden = !hasTouchId;
  /* Touch ID cannot be turned off without a password, or nothing could open the vault. */
  el('touchid-disable').hidden = !hasPassword;
  el('setpass-open').hidden = hasPassword;
  el('unlock-pass-area').hidden = !hasPassword;
  el('unlock-touch-only').hidden = hasPassword;
  if (section === 'main') render();
  if (section !== 'unlock' || !hasTouchId) el(section).querySelector('input')?.focus();
}

async function saveAccounts(): Promise<void> {
  if (!key || !vault) throw new Error('Vault is locked');
  vault = await seal(key, vault, accounts);
  await chrome.storage.local.set({ vault });
}

/** Returns the new password when both fields match, otherwise alerts and returns null. */
function readNewPassword(prefix: 'setup' | 'reset' | 'setpass'): string | null {
  const pass = el<HTMLInputElement>(prefix + '-pass').value;
  /*
   * A stolen vault can be attacked offline, so PBKDF2 alone is not enough for short passwords.
   * The form also enforces this with minlength. This check covers any path around the form.
   */
  if (pass.length < MIN_PASSWORD_LENGTH) {
    alert(`Password minimal ${MIN_PASSWORD_LENGTH} karakter.`);
    return null;
  }
  if (pass !== el<HTMLInputElement>(prefix + '-pass2').value) {
    alert('Password tidak sama.');
    return null;
  }
  return pass;
}

async function render(): Promise<void> {
  listEl.replaceChildren();
  for (const [i, acc] of accounts.entries()) {
    const code = await totp(acc.secret);
    const li = document.createElement('li');
    li.innerHTML = '<div><div class="name"></div><div class="code" title="Klik untuk copy"></div></div><button>Hapus</button>';
    const codeEl = li.querySelector('.code') as HTMLDivElement;
    (li.querySelector('.name') as HTMLDivElement).textContent = acc.name;
    codeEl.textContent = code;
    codeEl.onclick = () => navigator.clipboard.writeText(code);
    (li.querySelector('button') as HTMLButtonElement).onclick = async () => {
      if (!confirm(`Hapus akun "${acc.name}"?`)) return;
      accounts.splice(i, 1);
      await saveAccounts();
      render();
    };
    listEl.append(li);
  }
}

function tick(): void {
  if (!key) return;
  const left = 30 - (Math.floor(Date.now() / 1000) % 30);
  timerEl.textContent = `Kode baru dalam ${left} detik`;
  if (left === 30) render();
}

/** Keeps the opened key for this browser session. The caller decides which screen comes next. */
async function unlocked(newKey: CryptoKey, value: unknown): Promise<void> {
  key = newKey;
  accounts = value as Account[];
  await chrome.storage.session.set({ key: await exportKey(newKey) });
  tick();
}

async function init(): Promise<void> {
  const local = await chrome.storage.local.get(['vault']);
  vault = (local.vault as Vault | undefined) ?? null;
  if (!vault) return show('setup');
  const session = await chrome.storage.session.get(['key', 'pendingRecovery']);
  if (typeof session.key === 'string') {
    try {
      const k = await importKey(session.key);
      await unlocked(k, await unseal(k, vault));
      if (typeof session.pendingRecovery === 'string') return showRecovery(session.pendingRecovery);
      return show('main');
    } catch {
      await chrome.storage.session.remove('key');
    }
  }
  show('unlock');
  /* Ask for Touch ID right away, so opening the popup is the only step. Cancelling falls back to the password. */
  if (vault.touchId) touchIdUnlock(false);
}

/** Opens the vault with Touch ID. Errors are shown only when the user pressed the button. */
async function touchIdUnlock(fromButton: boolean): Promise<void> {
  if (!vault?.touchId) return;
  try {
    const opened = await unlockWithTouchId(vault, await getPrf(vault.touchId.credId, vault.touchId.prfSalt));
    await unlocked(opened.key, opened.value);
    show('main');
  } catch (err) {
    if (fromButton) alert('Touch ID gagal: ' + (err as Error).message);
  }
}

el<HTMLButtonElement>('touchid-unlock').onclick = () => touchIdUnlock(true);

el<HTMLButtonElement>('touchid-enable').onclick = async () => {
  if (!key || !vault) return;
  try {
    const reg = await registerTouchId();
    vault = await addTouchId(vault, key, reg.credId, reg.prfSalt, reg.prf);
    await chrome.storage.local.set({ vault });
    alert('Touch ID aktif. Saat browser dibuka lagi, cukup tempel jari.');
  } catch (err) {
    alert('Touch ID belum aktif: ' + (err as Error).message);
  }
  show('main');
};

el('touchid-disable').onclick = async (e) => {
  e.preventDefault();
  if (!vault?.password || !confirm('Matikan Touch ID? Setelah ini buka pakai password.')) return;
  vault = removeTouchId(vault);
  await chrome.storage.local.set({ vault });
  show('main');
};

/**
 * Stores the first vault and opens it.
 * Accounts saved in plain text by older versions are moved into the vault, then the plain copy is deleted.
 */
async function storeNewVault(newVault: Vault, newKey: CryptoKey, legacy: Account[]): Promise<void> {
  vault = newVault;
  await chrome.storage.local.set({ vault });
  await chrome.storage.local.remove('accounts');
  await unlocked(newKey, legacy);
}

async function legacyAccounts(): Promise<Account[]> {
  return (await chrome.storage.local.get({ accounts: [] })).accounts as Account[];
}

el<HTMLButtonElement>('setup-touchid').onclick = async () => {
  /* The passkey is registered first, so a failed or cancelled Touch ID stores nothing. */
  let reg;
  try {
    reg = await registerTouchId();
  } catch (err) {
    alert('Touch ID belum aktif: ' + (err as Error).message);
    return;
  }
  const legacy = await legacyAccounts();
  const created = await createVault(legacy);
  await storeNewVault(await addTouchId(created.vault, created.key, reg.credId, reg.prfSalt, reg.prf), created.key, legacy);
  show('main');
};

el<HTMLFormElement>('setup-form').onsubmit = async (e) => {
  e.preventDefault();
  const pass = readNewPassword('setup');
  if (pass === null) return;
  const legacy = await legacyAccounts();
  const created = await createVault(legacy);
  const withPass = await addPassword(created.vault, created.key, pass);
  await storeNewVault(withPass.vault, created.key, legacy);
  (e.target as HTMLFormElement).reset();
  await showNewRecoveryCode(withPass.recoveryCode);
};

el<HTMLButtonElement>('setpass-open').onclick = () => show('setpass');
el('setpass-back').onclick = (e) => { e.preventDefault(); show('main'); };

el<HTMLFormElement>('setpass-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!key || !vault) return;
  const pass = readNewPassword('setpass');
  if (pass === null) return;
  const withPass = await addPassword(vault, key, pass);
  vault = withPass.vault;
  await chrome.storage.local.set({ vault });
  (e.target as HTMLFormElement).reset();
  await showNewRecoveryCode(withPass.recoveryCode);
};

/** Kept in memory-only session storage until confirmed, so closing the popup by accident does not lose it. */
async function showNewRecoveryCode(code: string): Promise<void> {
  await chrome.storage.session.set({ pendingRecovery: code });
  showRecovery(code);
}

function showRecovery(code: string): void {
  el('recovery-code').textContent = code;
  show('recovery');
}

el<HTMLButtonElement>('recovery-copy').onclick = () =>
  navigator.clipboard.writeText(el('recovery-code').textContent ?? '');

el<HTMLInputElement>('recovery-saved').onchange = (e) => {
  el<HTMLButtonElement>('recovery-done').disabled = !(e.target as HTMLInputElement).checked;
};

el<HTMLButtonElement>('recovery-done').onclick = async () => {
  /* The code is shown once. Clear it so it does not stay in the page or in memory. */
  await chrome.storage.session.remove('pendingRecovery');
  el('recovery-code').textContent = '';
  el<HTMLInputElement>('recovery-saved').checked = false;
  el<HTMLButtonElement>('recovery-done').disabled = true;
  show('main');
};

el<HTMLFormElement>('unlock-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!vault) return;
  const passEl = el<HTMLInputElement>('unlock-pass');
  try {
    const opened = await unlockWithPassword(passEl.value, vault);
    passEl.value = '';
    await unlocked(opened.key, opened.value);
    show('main');
  } catch {
    passEl.select();
    alert('Password salah.');
  }
};

el('forgot').onclick = (e) => { e.preventDefault(); show('reset'); };
el('reset-back').onclick = (e) => { e.preventDefault(); show('unlock'); };

el<HTMLFormElement>('reset-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!vault) return;
  const pass = readNewPassword('reset');
  if (pass === null) return;
  let opened;
  try {
    opened = await unlockWithRecovery(el<HTMLInputElement>('reset-code').value, vault);
  } catch {
    alert('Kode pemulihan salah.');
    return;
  }
  vault = await setPassword(vault, opened.key, pass);
  await chrome.storage.local.set({ vault });
  (e.target as HTMLFormElement).reset();
  await unlocked(opened.key, opened.value);
  alert('Password baru sudah disimpan. Kode pemulihan Anda tetap sama.');
  show('main');
};

el<HTMLButtonElement>('lock').onclick = async () => {
  key = null;
  accounts = [];
  listEl.replaceChildren();
  await chrome.storage.session.remove('key');
  show('unlock');
};

async function addAccount(account: Account): Promise<void> {
  accounts.push(account);
  await saveAccounts();
  render();
}

formEl.onsubmit = async (e) => {
  e.preventDefault();
  const name = el<HTMLInputElement>('name').value.trim();
  const secret = el<HTMLInputElement>('secret').value.replace(/\s/g, '').toUpperCase();
  try {
    if (base32Decode(secret).length === 0) throw new Error('empty');
  } catch {
    alert('Secret key tidak valid (harus base32).');
    return;
  }
  await addAccount({ name, secret });
  formEl.reset();
};

/** Minimal typing for the Shape Detection API, which the TypeScript DOM lib does not include yet. */
declare class BarcodeDetector {
  constructor(options: { formats: string[] });
  detect(image: ImageBitmapSource): Promise<{ rawValue: string }[]>;
}

/**
 * Screenshots the visible part of the current tab and reads the first 2FA QR code in it.
 * The activeTab permission allows the capture because the user opened the popup.
 */
async function scanCurrentTab(): Promise<Account> {
  if (typeof BarcodeDetector === 'undefined') {
    throw new Error('Browser ini belum mendukung BarcodeDetector untuk membaca QR.');
  }
  const dataUrl = await chrome.tabs.captureVisibleTab({ format: 'png' });
  const image = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const codes = await new BarcodeDetector({ formats: ['qr_code'] }).detect(image);
  const otp = codes.find((c) => c.rawValue.startsWith('otpauth://'));
  if (!otp) throw new Error('Tidak ada QR code 2FA yang terlihat di halaman ini.');
  return parseOtpauth(otp.rawValue);
}

el<HTMLButtonElement>('scan').onclick = async () => {
  try {
    await addAccount(await scanCurrentTab());
  } catch (err) {
    alert((err as Error).message);
  }
};

setInterval(tick, 1000);
init();
