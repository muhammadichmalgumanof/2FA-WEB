import { base32Decode, parseOtpauth, totp } from './totp.js';

interface Account {
  name: string;
  secret: string;
}

// ponytail: secrets stored in plain text in chrome.storage.local; encrypt with a passphrase if the device is shared.
const listEl = document.getElementById('list') as HTMLUListElement;
const timerEl = document.getElementById('timer') as HTMLDivElement;
const formEl = document.getElementById('add') as HTMLFormElement;
const nameInput = document.getElementById('name') as HTMLInputElement;
const secretInput = document.getElementById('secret') as HTMLInputElement;

async function getAccounts(): Promise<Account[]> {
  const data = await chrome.storage.local.get({ accounts: [] });
  return data.accounts as Account[];
}

async function saveAccounts(accounts: Account[]): Promise<void> {
  await chrome.storage.local.set({ accounts });
}

async function render(): Promise<void> {
  const accounts = await getAccounts();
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
      accounts.splice(i, 1);
      await saveAccounts(accounts);
      render();
    };
    listEl.append(li);
  }
}

function tick(): void {
  const left = 30 - (Math.floor(Date.now() / 1000) % 30);
  timerEl.textContent = `Kode baru dalam ${left} detik`;
  if (left === 30) render();
}

async function addAccount(account: Account): Promise<void> {
  const accounts = await getAccounts();
  accounts.push(account);
  await saveAccounts(accounts);
  render();
}

formEl.onsubmit = async (e) => {
  e.preventDefault();
  const name = nameInput.value.trim();
  const secret = secretInput.value.replace(/\s/g, '').toUpperCase();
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

(document.getElementById('scan') as HTMLButtonElement).onclick = async () => {
  try {
    await addAccount(await scanCurrentTab());
  } catch (err) {
    alert((err as Error).message);
  }
};

render();
tick();
setInterval(tick, 1000);
