<p align="center"><img src="icons/icon128.png" width="96" alt="Logo 2FA-WEB"></p>

# 2FA-WEB

**Kode 2FA seperti Google Authenticator, langsung di browser. Dibuka dengan Touch ID, dienkripsi, dan tidak pernah keluar dari laptop Anda.**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
![Runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen)
![Network access](https://img.shields.io/badge/akses%20internet-tidak%20ada-brightgreen)
![Platform](https://img.shields.io/badge/platform-macOS-lightgrey)

Saat login butuh kode 2FA, Anda tidak perlu lagi mengambil HP. Klik ikon extension, tempel jari, lalu klik kodenya untuk copy.

> **Saat ini baru untuk macOS.** Extension ini dibuat dan dites di Mac. Touch ID butuh Mac dengan Touch ID dan Apple Passwords. Windows dan Linux belum didukung.

<p align="center">
  <img src="docs/hero.png" alt="Tiga layar 2FA-WEB: layar pertama dengan tombol Touch ID, daftar akun dengan kode 6 digit, dan tampilan yang sama di mode gelap">
</p>

## Kenapa 2FA-WEB?

- **Lebih cepat dari HP.** Kode ada di browser, satu klik untuk copy.
- **Touch ID sungguhan.** Sidik jari ikut membuka enkripsi (WebAuthn PRF), bukan sekadar layar kunci.
- **Data tetap di laptop Anda.** Tidak ada server, akun, atau sinkronisasi cloud. Extension ini tidak punya izin mengakses internet.
- **Kompatibel dengan Google Authenticator.** Memakai standar TOTP (RFC 6238), jadi bisa dipakai di situs mana pun yang mendukung aplikasi authenticator.
- **Kecil dan bisa diperiksa.** Sekitar 800 baris TypeScript, tanpa library saat dijalankan. Kriptografi memakai Web Crypto bawaan browser.

## Fitur

| Fitur | Keterangan |
|---|---|
| **Scan QR** | Baca QR code 2FA langsung dari halaman setup di tab yang sedang dibuka. |
| **Input manual** | Tambah akun dengan nama dan secret key (base32). |
| **Kode 6 digit** | Bilah hitung mundur 30 detik, merah di 5 detik terakhir. Klik kartu akun untuk copy. |
| **Touch ID** | Buka extension dengan sidik jari lewat passkey di Apple Passwords. |
| **Password & kode pemulihan** | Cara membuka cadangan, dan jalan keluar kalau lupa password. |
| **Backup terenkripsi** | Export semua akun ke satu file berpassword, dan pulihkan di laptop atau browser lain. |
| **Kunci manual** | Tombol **Kunci** untuk mengunci sebelum meninggalkan laptop. |
| **Mode gelap** | Tampilan terang atau gelap otomatis, mengikuti pengaturan macOS. |

## Mulai cepat

Butuh Mac, [Node.js](https://nodejs.org), dan browser berbasis Chromium (Dia, Chrome, Arc, Edge, Brave).

```bash
git clone https://github.com/muhammadichmalgumanof/2FA-WEB.git
cd 2FA-WEB
npm install
npm run build
```

Lalu pasang di browser:

1. Buka `chrome://extensions`.
2. Nyalakan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder `2FA-WEB`.
4. Klik ikon puzzle di toolbar, lalu pin **2FA-WEB Authenticator**.

## Cara pakai

### 1. Kunci extension

Saat pertama kali dibuka, pilih cara membukanya:

- **Pakai Touch ID (disarankan).** Saat jendela passkey muncul, klik **Save another way**, lalu pilih **Apple Passwords**. Tempel jari dua kali.
- **Pakai password.** Minimal 12 karakter. Setelah itu muncul **kode pemulihan**. Catat dan simpan di luar browser.

Kalau mulai dengan Touch ID, tambahkan juga **password cadangan** lewat **Pengaturan** di bawah daftar akun. Tanpa password cadangan, menghapus passkey "2FA-WEB" dari Apple Passwords berarti semua akun hilang.

### 2. Tambah akun

1. Di situs yang mau diberi 2FA, buka halaman setup 2FA sampai QR code-nya terlihat.
2. Klik ikon extension, lalu klik **Scan QR di halaman ini**.
3. Masukkan kode 6 digit yang muncul ke situs itu untuk menyelesaikan setup.

Kalau scan tidak bisa, pilih opsi seperti "can't scan QR code?" di situs itu, lalu isi nama akun dan secret key secara manual.

### 3. Login sehari-hari

Klik ikon extension, lalu klik kode akun yang dibutuhkan untuk copy. Touch ID atau password diminta **sekali per sesi browser**. Setelah itu, membuka popup lagi tidak meminta apa-apa sampai browser ditutup atau Anda klik **Kunci**.

### 4. Backup

Buka **Pengaturan** di bawah daftar akun, lalu klik **Backup & pulihkan**. Halaman backup terbuka di tab baru.

- **Buat backup:** isi password backup, lalu klik **Download backup**. Hasilnya file `2fa-web-backup-YYYY-MM-DD.json`.
- **Pulihkan:** pilih file backup dan isi password-nya. Akun yang belum ada ditambahkan, dan akun yang sudah ada dilewati.

Backup tidak dibuat otomatis. Buat backup baru setiap kali menambah akun penting, lalu simpan file dan password backup-nya di tempat yang terpisah.

## Keamanan

### Cara membuka

| Cara membuka | Kapan dibuat | Dipakai untuk |
|---|---|---|
| **Touch ID** | Saat setup, atau lewat **Pengaturan** > Touch ID > **Aktifkan** | Buka sehari-hari |
| **Password** | Saat setup, atau lewat **Pengaturan** > **Buat password cadangan** | Cadangan kalau Touch ID tidak bisa |
| **Kode pemulihan** | Otomatis bersama password | Kalau lupa password: buka, lalu buat password baru |

Minimal harus ada satu dari Touch ID atau password. Touch ID tidak bisa dimatikan selama belum ada password.

### Yang dipakai

| Bagian | Cara |
|---|---|
| Enkripsi data akun | AES-256-GCM, kunci data acak, IV baru setiap simpan |
| Kunci dari password dan kode pemulihan | PBKDF2-SHA256, 600.000 iterasi, salt acak |
| Kunci dari Touch ID | WebAuthn PRF (32 byte rahasia) lalu HKDF-SHA256 |
| Kode pemulihan | 160 bit acak, ditulis sebagai 32 karakter base32 |
| File backup | AES-256-GCM, kunci dari password backup (PBKDF2-SHA256, 600.000 iterasi) |
| Kunci yang sedang terbuka | `chrome.storage.session`, hanya di memori, hilang saat browser ditutup |

Yang tersimpan di disk (`chrome.storage.local`) hanya data terenkripsi. Password, kode pemulihan, dan rahasia Touch ID tidak pernah disimpan.

### Yang dilindungi

- **File profil browser yang dicuri**, misalnya dari backup Time Machine, hanya berisi data terenkripsi. Vault yang hanya memakai Touch ID tidak bisa ditebak, karena kuncinya 256 bit acak. Vault dengan password hanya sekuat password itu, karena itu panjang minimal 12 karakter.
- **Isi vault yang diubah diam-diam** ditolak oleh tag AES-GCM. Vault atau file backup yang jumlah iterasinya diturunkan juga ditolak.
- **Website dan extension lain** tidak bisa membaca data. Tidak ada content script, `host_permissions`, maupun `externally_connectable`.
- **File backup palsu atau rusak** dicek dulu sebelum dipakai: format, iterasi, dan setiap secret harus base32 yang valid.

### Yang tidak dilindungi

- **Program jahat yang sudah menguasai Mac Anda.** Batasan ini berlaku untuk semua authenticator.
- **Orang yang memakai laptop Anda saat extension sedang terbuka.** Klik **Kunci** sebelum meninggalkan laptop. Belum ada kunci otomatis.
- **Kalau semua cara membuka hilang** (Touch ID, password, dan kode pemulihan) dan tidak ada backup, akun tidak bisa dipulihkan. Tidak ada server atau pintu belakang.
- **Kode pemulihan yang di-copy** bisa tersimpan di riwayat clipboard manager, seperti Maccy atau Raycast. Hapus item itu dari riwayat setelah disimpan.

## Kompatibilitas

| Platform / fitur | Status |
|---|---|
| **Dia** di macOS | Dites, semua fitur berjalan, termasuk Touch ID dengan Apple Passwords |
| **Chrome, Arc, Edge, Brave** di macOS | Seharusnya berjalan karena berbasis Chromium, tapi belum dites |
| **Windows dan Linux** | Belum didukung. Touch ID dan scan QR tidak tersedia di sana, dan belum ada fitur yang dites di platform itu. |
| **Touch ID** | Butuh Mac dengan Touch ID dan passkey di Apple Passwords. Passkey di profil browser ("Your Dia profile") tidak mendukung PRF dan akan ditolak. |
| **Scan QR** | Memakai `BarcodeDetector` bawaan browser, yang tersedia di Chrome versi macOS. |
| **Pengaturan 2FA** | SHA1, 6 digit, 30 detik, standar Google Authenticator dan hampir semua situs. QR dengan pengaturan lain ditolak. |

## FAQ

**Lupa password, bagaimana?**
Di layar terkunci, klik **Lupa password? Pakai kode pemulihan**. Masukkan kode itu dan password baru. Semua akun tetap ada.

**Pindah laptop atau browser, bagaimana?**
Buat backup di laptop lama. Di laptop baru, pasang extension, setup Touch ID atau password, lalu pulihkan dari file backup.

**Kenapa harus pilih "Save another way" lalu Apple Passwords?**
Hanya passkey di Apple Passwords yang mendukung WebAuthn PRF. PRF inilah yang membuat Touch ID benar-benar ikut membuka enkripsi. Passkey di profil browser tidak mendukungnya.

**Kenapa backup dibuka di tab, bukan di popup?**
Popup extension tertutup sendiri saat jendela pilih file atau simpan file macOS muncul.

**Apakah data dikirim ke mana-mana?**
Tidak. Extension ini hanya punya izin `storage` dan `activeTab` (untuk screenshot tab saat scan QR). Tidak ada izin akses ke website mana pun.

## Development

```bash
npm run watch   # compile ulang otomatis setiap file di src/ berubah
npm test        # compile, lalu tes TOTP (contoh RFC 6238), enkripsi, dan backup
```

Setelah mengubah kode, klik reload di kartu extension di `chrome://extensions`.

| File | Isi |
|---|---|
| `src/totp.ts` | Hitung kode TOTP dan baca QR `otpauth://` |
| `src/vault.ts` | Enkripsi: vault, password, kode pemulihan, Touch ID, dan backup |
| `src/touchid.ts` | Daftarkan passkey Touch ID dan baca hasil PRF-nya |
| `src/popup.ts` | Semua layar popup dan halaman backup |
| `popup.html`, `popup.css` | Struktur dan tampilan popup (terang dan gelap) |
| `manifest.json` | Pengaturan extension (Manifest V3) |
| `icons/` | Logo extension: `icon.svg` dan PNG 16, 32, 48, 128 px |
| `test/*.test.mjs` | Tes TOTP, enkripsi, dan backup |

> **Jangan ubah atau hapus field `key` di `manifest.json`.** Field ini mengunci ID extension ke `fnbcfmaolmjgdhmholimgpfijjlchkho`, di mana pun foldernya. Data akun dan passkey Touch ID terikat ke ID ini. Kalau ID berubah, extension terlihat seperti baru, dan akun lama tidak bisa diakses.

## Rencana

- Kunci otomatis setelah tidak dipakai beberapa lama.
- Ganti password tanpa lewat kode pemulihan.
- Dukungan Windows dan Linux: buka kunci dengan password saja, dan scan QR dengan library pengganti `BarcodeDetector`.
