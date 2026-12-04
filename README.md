# 2FA-WEB

Browser extension (Chrome, Edge, Arc, dan browser lain berbasis Chromium) untuk menampilkan kode 2FA 6 digit, sama seperti Google Authenticator.

Kode dihitung dengan standar TOTP (RFC 6238: HMAC-SHA1, 6 digit, berganti tiap 30 detik) memakai Web Crypto bawaan browser, tanpa library tambahan.

## Fitur

- Scan QR code 2FA yang tampil di halaman yang sedang dibuka.
- Tambah akun manual dengan nama dan secret key (base32).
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

1. Saat pertama kali membuka extension, buat password. Password ini diminta lagi setiap kali browser dibuka ulang.
1. Di situs yang mau diberi 2FA, buka halaman setup 2FA sampai QR code-nya terlihat di layar.
2. Klik ikon extension, lalu klik **Scan QR di halaman ini**. Akun langsung ditambahkan.
3. Masukkan kode 6 digit yang muncul ke situs tersebut.

Kalau scan tidak bisa, pilih opsi memasukkan key secara manual di situs itu (misalnya "can't scan QR code?"). Copy secret key-nya, lalu isi nama akun dan secret key di popup dan klik **Tambah**.

Scan QR memakai `BarcodeDetector` bawaan browser. API ini tersedia di Chrome versi macOS, ChromeOS, dan Android, tapi belum di Windows dan Linux. Hanya QR dengan pengaturan standar Google Authenticator yang didukung: SHA1, 6 digit, 30 detik.

## Development

```
npm run watch   # compile ulang otomatis setiap file di src/ berubah
npm test        # compile, lalu tes kode TOTP dengan contoh dari RFC 6238
```

Setelah mengubah kode, klik tombol reload extension di `chrome://extensions`.

Struktur:

- `src/totp.ts`: menghitung kode TOTP.
- `src/vault.ts`: enkripsi data akun dengan password.
- `src/popup.ts`: tampilan popup (password, daftar akun, tambah, hapus, copy, scan).
- `popup.html`, `manifest.json`: halaman popup dan pengaturan extension (Manifest V3).
- `test/totp.test.mjs`, `test/vault.test.mjs`: tes kode TOTP dan enkripsi.

## Keamanan

Semua akun dienkripsi dengan password yang Anda buat saat pertama kali membuka extension:

- Data akun dienkripsi AES-256-GCM dengan kunci data acak. IV baru dipakai setiap kali data disimpan.
- Kunci data itu disimpan dua kali dalam bentuk terkunci: sekali dengan password, sekali dengan kode pemulihan. Kunci pembungkusnya dibuat dengan PBKDF2-SHA256 (600.000 iterasi) dan salt acak.
- Yang tersimpan di disk (`chrome.storage.local`) hanya data terenkripsi. Password dan kode pemulihan tidak pernah disimpan.
- Setelah dibuka, kunci enkripsi disimpan di `chrome.storage.session`. Penyimpanan ini hanya ada di memori dan hilang saat browser ditutup, jadi password diminta sekali per sesi browser. Tombol **Kunci** menghapusnya lebih awal.
- Akun dari versi lama yang masih tersimpan tanpa enkripsi otomatis dienkripsi saat password dibuat, lalu salinan tanpa enkripsinya dihapus.

### Kode pemulihan

Setelah password dibuat, extension menampilkan **kode pemulihan** 32 karakter, misalnya `TFDG-E5NW-...`. Kode ini hanya ditampilkan sekali. Simpan di luar browser, misalnya dicatat di kertas.

Kalau lupa password, klik **Lupa password? Pakai kode pemulihan** di layar password. Masukkan kode itu dan password baru. Semua akun tetap ada, dan kode pemulihannya tetap sama. Besar-kecil huruf, strip, dan spasi diabaikan. Angka 0, 1, dan 8 dibaca sebagai huruf O, I, dan B.

Batasan yang perlu diketahui:

- **Kalau password dan kode pemulihan sama-sama hilang, semua akun tidak bisa dibuka lagi.** Tidak ada server atau pintu belakang untuk memulihkannya.
- Siapa pun yang memegang kode pemulihan bisa membuka semua akun dan mengganti password. Simpan kodenya serahasia password.
- Selama terbuka, kunci ada di memori browser. Program jahat yang sudah menguasai komputer atau profil browser Anda tetap bisa membacanya. Klik **Kunci** kalau meninggalkan komputer.
- Belum ada kunci otomatis setelah tidak dipakai beberapa lama.
- Belum ada backup. Kalau extension dihapus, semua akun ikut hilang. Simpan secret key di tempat lain juga.

## Rencana

- Kunci otomatis setelah tidak dipakai.
- Ganti password.
- Backup dan restore.
