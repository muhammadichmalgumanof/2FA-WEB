import { base32Decode, totp } from './totp.js';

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
  const accounts = await getAccounts();
  accounts.push({ name, secret });
  await saveAccounts(accounts);
  formEl.reset();
  render();
};

render();
tick();
setInterval(tick, 1000);
