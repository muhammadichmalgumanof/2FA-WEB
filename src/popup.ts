import { base32Decode, parseOtpauth, totp } from './totp.js';
import { getPrf, registerTouchId } from './touchid.js';
import {
  addPassword, addTouchId, BackupFormatError, createBackup, createVault, exportKey, importKey, openBackup,
  removeTouchId, seal, setPassword, unlockWithPassword, unlockWithRecovery, unlockWithTouchId, unseal, type Vault,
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

const SECTIONS = ['setup', 'recovery', 'unlock', 'reset', 'setpass', 'main', 'backup'] as const;

/**
 * The same page also runs in a normal tab, opened as popup.html#backup.
 * The popup closes when a macOS file dialog takes focus, so backup and restore happen in the tab.
 */
const IN_BACKUP_TAB = location.hash === '#backup';
document.body.classList.toggle('tab', IN_BACKUP_TAB);

/** The screen shown right after the vault opens. */
function showHome(): void {
  show(IN_BACKUP_TAB ? 'backup' : 'main');
}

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
function readNewPassword(prefix: 'setup' | 'reset' | 'setpass' | 'backup'): string | null {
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

const TRASH_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';

let toastTimer = 0;
function toast(message: string): void {
  const t = el('toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

/** Builds one account card. Every user-provided string goes in through textContent, never innerHTML. */
function accountCard(acc: Account, index: number, code: string): HTMLLIElement {
  const li = document.createElement('li');
  li.title = 'Klik untuk copy';
  li.innerHTML = '<div class="name"><span class="issuer"></span><span class="colon">:</span><span class="acct"></span></div>'
    + '<div class="code"><span></span><span></span></div>'
    + `<button class="del" type="button" title="Hapus akun">${TRASH_ICON}</button>`;
  /*
   * "Issuer:account" from a QR code is shown as two lines.
   * The hidden colon keeps the full name in textContent, which tests and screen readers rely on.
   */
  const colon = acc.name.indexOf(':');
  const [issuer, account] = colon > 0 ? [acc.name.slice(0, colon), acc.name.slice(colon + 1)] : [acc.name, ''];
  (li.querySelector('.issuer') as HTMLElement).textContent = issuer;
  (li.querySelector('.acct') as HTMLElement).textContent = account;
  if (!account) (li.querySelector('.colon') as HTMLElement).remove();
  const [first, second] = li.querySelectorAll<HTMLSpanElement>('.code span');
  first.textContent = code.slice(0, 3);
  second.textContent = code.slice(3);
  li.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast(`Kode ${issuer} disalin`);
    } catch {
      toast('Gagal menyalin. Coba klik lagi.');
    }
  };
  (li.querySelector('.del') as HTMLButtonElement).onclick = async (e) => {
    e.stopPropagation();
    if (!confirm(`Hapus akun "${acc.name}"?`)) return;
    accounts.splice(index, 1);
    await saveAccounts();
    render();
  };
  return li;
}

/** The 30-second window last drawn, so a new code is rendered once per window and not on every tick. */
let lastRenderedWindow = 0;

async function render(): Promise<void> {
  lastRenderedWindow = Math.floor(Date.now() / 1000 / 30);
  const cards = await Promise.all(accounts.map(async (acc, i) => accountCard(acc, i, await totp(acc.secret))));
  listEl.replaceChildren(...cards);
  el('empty').hidden = accounts.length > 0;
  tick();
}

function tick(): void {
  if (!key) return;
  const now = Date.now() / 1000;
  const left = 30 - (Math.floor(now) % 30);
  timerEl.textContent = `Kode baru dalam ${left} detik`;
  const progress = el('progress');
  progress.style.width = `${(left / 30) * 100}%`;
  const urgent = left <= 5;
  progress.classList.toggle('urgent', urgent);
  for (const c of listEl.querySelectorAll('.code')) c.classList.toggle('urgent', urgent);
  if (lastRenderedWindow !== Math.floor(now / 30)) render();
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
      return showHome();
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
    showHome();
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
    showHome();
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
  showHome();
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

el<HTMLButtonElement>('backup-open').onclick = async () => {
  if (IN_BACKUP_TAB) return show('backup');
  await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html#backup') });
  window.close();
};

el('backup-back').onclick = (e) => { e.preventDefault(); show('main'); };

el<HTMLFormElement>('backup-form').onsubmit = async (e) => {
  e.preventDefault();
  const pass = readNewPassword('backup');
  if (pass === null) return;
  const backup = await createBackup(pass, accounts);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `2fa-web-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  /* The browser needs the URL until the download has started. */
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  (e.target as HTMLFormElement).reset();
  alert(`Backup ${accounts.length} akun sudah di-download. Simpan file dan password backup-nya di tempat terpisah.`);
};

/** A restored file comes from outside. Only well-formed accounts with a valid base32 secret are accepted. */
function isAccountList(value: unknown): value is Account[] {
  return Array.isArray(value) && value.every((a) => {
    if (typeof a?.name !== 'string' || typeof a?.secret !== 'string') return false;
    try {
      return base32Decode(a.secret).length > 0;
    } catch {
      return false;
    }
  });
}

el<HTMLFormElement>('restore-form').onsubmit = async (e) => {
  e.preventDefault();
  const file = el<HTMLInputElement>('restore-file').files?.[0];
  if (!file) return;
  let restored: unknown;
  try {
    restored = await openBackup(el<HTMLInputElement>('restore-pass').value, JSON.parse(await file.text()));
  } catch (err) {
    if (err instanceof BackupFormatError) alert(err.message);
    else if (err instanceof SyntaxError) alert('File ini bukan backup 2FA-WEB.');
    else alert('Password backup salah.');
    return;
  }
  if (!isAccountList(restored)) {
    alert('Isi backup tidak valid.');
    return;
  }
  const known = new Set(accounts.map((a) => a.name + '\n' + a.secret));
  const added: Account[] = [];
  for (const { name, secret } of restored) {
    const id = name + '\n' + secret;
    if (known.has(id)) continue;
    known.add(id);
    added.push({ name, secret });
  }
  accounts.push(...added);
  await saveAccounts();
  (e.target as HTMLFormElement).reset();
  alert(`${added.length} akun dipulihkan. ${restored.length - added.length} akun sudah ada dan dilewati.`);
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
