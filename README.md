# 2FA-WEB

Browser extension (Chrome, Edge, Arc, dan browser lain berbasis Chromium) untuk menampilkan kode 2FA 6 digit, sama seperti Google Authenticator.

Kode dihitung dengan standar TOTP (RFC 6238: HMAC-SHA1, 6 digit, berganti tiap 30 detik) memakai Web Crypto bawaan browser, tanpa library tambahan.

## Fitur

- Scan QR code 2FA yang tampil di halaman yang sedang dibuka.
- Tambah akun manual dengan nama dan secret key (base32).
- Tampilkan kode 6 digit dan hitung mundur sampai kode berganti.
- Klik kode untuk copy.
- Hapus akun.
- Backup semua akun ke file terenkripsi, dan pulihkan dari file itu.

## Build

Butuh Node.js.

```
npm install
npm run build
```

Hasil compile masuk ke folder `dist/`.

## Pasang di browser

1. Buka `chrome://extensions`.
2. Nyalakan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder repo ini (folder yang berisi `manifest.json`).

## Cara pakai

1. Saat pertama kali membuka extension, klik **Pakai Touch ID** (lihat [Touch ID](#touch-id)), atau buat password.
2. Di situs yang mau diberi 2FA, buka halaman setup 2FA sampai QR code-nya terlihat di layar.
3. Klik ikon extension, lalu klik **Scan QR di halaman ini**. Akun langsung ditambahkan.
4. Masukkan kode 6 digit yang muncul ke situs tersebut.

Kalau scan tidak bisa, pilih opsi memasukkan key secara manual di situs itu (misalnya "can't scan QR code?"). Copy secret key-nya, lalu isi nama akun dan secret key di popup dan klik **Tambah**.

Scan QR memakai `BarcodeDetector` bawaan browser. API ini tersedia di Chrome versi macOS, ChromeOS, dan Android, tapi belum di Windows dan Linux. Hanya QR dengan pengaturan standar Google Authenticator yang didukung: SHA1, 6 digit, 30 detik.

## Development

```
npm run watch   # compile ulang otomatis setiap file di src/ berubah
npm test        # compile, lalu tes kode TOTP (contoh RFC 6238) dan enkripsi
```

Setelah mengubah kode, klik tombol reload extension di `chrome://extensions`.

ID extension dikunci lewat field `key` di `manifest.json`, jadi selalu `fnbcfmaolmjgdhmholimgpfijjlchkho` di mana pun foldernya. Jangan ubah atau hapus field itu. Data akun dan passkey Touch ID terikat ke ID ini. Kalau ID berubah, extension terlihat seperti baru, dan akun lama tidak bisa diakses.

Struktur:

- `src/totp.ts`: menghitung kode TOTP.
- `src/vault.ts`: enkripsi data akun dengan password, kode pemulihan, dan Touch ID.
- `src/touchid.ts`: mendaftarkan passkey Touch ID dan membaca hasil PRF-nya.
- `src/popup.ts`: tampilan popup (Touch ID, password, daftar akun, tambah, hapus, copy, scan).
- `popup.html`, `manifest.json`: halaman popup dan pengaturan extension (Manifest V3).
- `test/totp.test.mjs`, `test/vault.test.mjs`: tes kode TOTP dan enkripsi.

## Keamanan

Semua akun dienkripsi. Saat pertama kali membuka extension, Anda memilih cara membukanya: Touch ID, password, atau keduanya.

- Data akun dienkripsi AES-256-GCM dengan kunci data acak. IV baru dipakai setiap kali data disimpan.
- Kunci data itu disimpan dalam bentuk terkunci, satu salinan untuk setiap cara membuka: Touch ID, password, dan kode pemulihan. Password dan kode pemulihan selalu dibuat bersamaan. Kunci pembungkusnya dibuat dengan PBKDF2-SHA256 (600.000 iterasi) dan salt acak, atau dari Touch ID (lihat di bawah).
- Yang tersimpan di disk (`chrome.storage.local`) hanya data terenkripsi. Password, kode pemulihan, dan rahasia Touch ID tidak pernah disimpan.
- Setelah dibuka, kunci enkripsi disimpan di `chrome.storage.session`. Penyimpanan ini hanya ada di memori dan hilang saat browser ditutup, jadi Touch ID atau password diminta sekali per sesi browser. Tombol **Kunci** menghapusnya lebih awal.
- Akun dari versi lama yang masih tersimpan tanpa enkripsi otomatis dienkripsi saat pertama kali dikunci, lalu salinan tanpa enkripsinya dihapus.

### Kode pemulihan

Setiap kali password dibuat, baik di awal maupun sebagai password cadangan, extension menampilkan **kode pemulihan** 32 karakter, misalnya `TFDG-E5NW-...`. Kode ini hanya ditampilkan sekali. Simpan di luar browser, misalnya dicatat di kertas.

Kalau lupa password, klik **Lupa password? Pakai kode pemulihan** di layar password. Masukkan kode itu dan password baru. Semua akun tetap ada, dan kode pemulihannya tetap sama. Besar-kecil huruf, strip, dan spasi diabaikan. Angka 0, 1, dan 8 dibaca sebagai huruf O, I, dan B.

### Backup

Klik **Backup & pulihkan** di bawah daftar akun. Halaman backup terbuka di tab baru, karena popup extension tertutup sendiri saat jendela pilih file macOS muncul.

- **Buat backup:** isi password backup (minimal 12 karakter), lalu klik **Download backup**. File `2fa-web-backup-YYYY-MM-DD.json` berisi semua akun, dienkripsi AES-256-GCM dengan kunci dari password backup (PBKDF2-SHA256, 600.000 iterasi, salt acak).
- **Pulihkan:** pilih file backup, isi password backup-nya, lalu klik **Pulihkan**. Akun yang belum ada ditambahkan, dan akun yang sudah ada dilewati.

File backup tidak bergantung pada Touch ID, password vault, atau ID extension. Jadi file ini bisa dipulihkan di browser atau laptop lain, setelah extension di sana disetup. Isi file dicek sebelum dipakai: format, batas bawah iterasi, dan secret base32 yang valid.

Simpan file backup dan password backup di tempat yang terpisah. Siapa pun yang memegang keduanya bisa membaca semua akun. Kalau password backup lupa, file itu tidak bisa dibuka.

### Touch ID

Di layar pertama, klik **Pakai Touch ID**. Kalau sudah memakai password, klik **Aktifkan Touch ID** di bawah daftar akun. Saat jendela passkey muncul, klik **Save another way**, lalu pilih **Apple Passwords**. Tempelkan jari dua kali. Extension mengecek bahwa Touch ID selalu memberi kunci yang sama.

Setelah itu, setiap kali popup dibuka dalam keadaan terkunci, Touch ID langsung diminta. Kalau ada password cadangan dan Touch ID dibatalkan, buka dengan password.

Kalau mulai dengan Touch ID saja, belum ada password dan kode pemulihan. Klik **Buat password cadangan** di bawah daftar akun untuk membuat password, sekaligus mendapat kode pemulihan. Selama belum ada password, Touch ID tidak bisa dimatikan.

Touch ID di sini benar-benar ikut mengenkripsi, bukan sekadar penjaga pintu. Passkey dengan ekstensi WebAuthn PRF memberi 32 byte rahasia. Rahasia itu, lewat HKDF-SHA256, mengunci salinan ketiga kunci data. Rahasia itu tidak pernah disimpan.

- Hanya bisa dengan passkey di **Apple Passwords** (iCloud Keychain). Passkey di "Your Dia profile" atau profil browser lain tidak mendukung PRF dan akan ditolak.
- PRF dengan Apple Passwords sudah dicek berjalan dari halaman extension di Dia (Chromium 158) di macOS. Browser lain berbasis Chromium seharusnya sama, tapi belum dicoba.
- Kalau passkey dihapus dari Apple Passwords, Touch ID berhenti bekerja. Password dan kode pemulihan tetap bisa dipakai, kalau sudah dibuat.
- **Kalau hanya memakai Touch ID tanpa password cadangan, menghapus passkey "2FA-WEB" dari Apple Passwords berarti semua akun hilang.** Passkey ikut tersinkron di iCloud, jadi tetap aman kalau laptop rusak.

Batasan yang perlu diketahui:

- **Kalau semua cara membuka hilang (Touch ID, password, dan kode pemulihan), semua akun tidak bisa dibuka lagi.** Tidak ada server atau pintu belakang untuk memulihkannya.
- Siapa pun yang memegang kode pemulihan bisa membuka semua akun dan mengganti password. Simpan kodenya serahasia password.
- Selama terbuka, kunci ada di memori browser. Program jahat yang sudah menguasai komputer atau profil browser Anda tetap bisa membacanya. Klik **Kunci** kalau meninggalkan komputer.
- Belum ada kunci otomatis setelah tidak dipakai beberapa lama.
- Backup tidak dibuat otomatis. Buat backup baru setiap kali menambah akun penting.

## Rencana

- Kunci otomatis setelah tidak dipakai.
- Ganti password.
