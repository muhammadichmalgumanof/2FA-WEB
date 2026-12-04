# 2FA-WEB

Browser extension (Chrome, Edge, Arc, dan browser lain berbasis Chromium) untuk menampilkan kode 2FA 6 digit, sama seperti Google Authenticator.

Kode dihitung dengan standar TOTP (RFC 6238: HMAC-SHA1, 6 digit, berganti tiap 30 detik) memakai Web Crypto bawaan browser, tanpa library tambahan.

## Fitur

- Tambah akun dengan nama dan secret key (base32).
- Tampilkan kode 6 digit dan hitung mundur sampai kode berganti.
- Klik kode untuk copy.
- Hapus akun.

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

1. Di situs yang mau diberi 2FA, buka halaman setup 2FA. Pilih opsi untuk memasukkan key secara manual (misalnya "can't scan QR code?"), lalu copy secret key-nya.
2. Klik ikon extension, isi nama akun dan secret key, lalu klik **Tambah**.
3. Masukkan kode 6 digit yang muncul ke situs tersebut.

## Development

```
npm run watch   # compile ulang otomatis setiap file di src/ berubah
npm test        # compile, lalu tes kode TOTP dengan contoh dari RFC 6238
```

Setelah mengubah kode, klik tombol reload extension di `chrome://extensions`.

Struktur:

- `src/totp.ts`: menghitung kode TOTP.
- `src/popup.ts`: tampilan popup (daftar akun, tambah, hapus, copy).
- `popup.html`, `manifest.json`: halaman popup dan pengaturan extension (Manifest V3).
- `test/totp.test.mjs`: tes kode TOTP.

## Keamanan

Secret key disimpan tanpa enkripsi di `chrome.storage.local`. Siapa pun yang bisa membuka profil browser ini bisa membacanya. Jangan dipakai untuk akun penting sebelum fitur enkripsi ditambahkan.

Belum ada backup. Kalau extension dihapus, semua akun ikut hilang. Simpan secret key di tempat lain juga.

## Rencana

- Enkripsi secret key dengan password.
- Scan QR code.
- Backup dan restore.
