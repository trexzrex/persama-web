# Pengajuan sekolah KATALIS — fixture lokal

Mode ini hanya aktif di `development`, dengan kedua flag di bawah, tanpa mode KATALIS lain atau Vercel, dan dengan alamat database persis seperti contoh. PostgreSQL uji harus sudah berjalan di `127.0.0.1:55431`. Role lokal `katalis_fixture` harus bisa membuat database baru dan memiliki database tersebut. Jangan muat berkas environment, kredensial, atau data dari produksi.

Jalankan dari root Webpersama dengan PowerShell dan Node.js 22.23.5 atau lebih baru:

```powershell
$env:NODE_ENV = 'development'
$env:KATALIS_LOCAL_APPLICATION = '1'
$env:KATALIS_LOCAL_STUDENT = '1'
$env:DATABASE_URI = 'postgresql://katalis_fixture@127.0.0.1:55431/katalis_application_test?sslmode=disable'
$env:KATALIS_STUDENT_TOKEN = 'a' * 64
$env:KATALIS_STUDENT_KEY = 'b' * 64
$env:PAYLOAD_SECRET = 'c' * 64

node --conditions=development --no-warnings scripts/seed-katalis-application.mjs
node node_modules/next/dist/bin/next dev --turbopack --hostname 127.0.0.1 --port 3117
```

Untuk membuka panel dari perangkat lain di LAN, set `KATALIS_LOCAL_LAN=1` di KATALIS dan Webpersama, jalankan kedua server dengan `--hostname 0.0.0.0`, lalu buka `http://<IP-LAN>:3116` dan `http://<IP-LAN>:3117/admin/pengajuan-uji`. KATALIS hanya menerima origin IPv4 privat pada port `3116` dan hanya saat flag itu aktif. Jangan pakai pada Wi-Fi publik; akun uji memakai kata sandi contoh. Firewall Windows harus mengizinkan Node.js masuk.

Seed memakai Payload Local API untuk menerbitkan `uji-pengajuan-sekolah`. Jalankan sebelum memulai server; seed boleh diulang dan mempertahankan pengajuan yang telah tersimpan. Kunci dan kata sandi contoh ini hanya untuk fixture loopback. NIS fiktif `00017001`–`00017004` memakai kata sandi yang sama persis dengan NIS, termasuk nol di depan. Grup dipilih saat mengirim, tidak terikat ke akun.

| Akun Payload | Kata sandi fixture | Akses pengajuan |
| --- | --- | --- |
| `reviewer@fixture.example.test` | `Fixture-Reviewer-3117!` | Baca `/admin/pengajuan-uji` |
| `unassigned@fixture.example.test` | `Fixture-Unassigned-3117!` | Tidak punya akses |

`KATALIS_FIXTURE_REVIEWER_PASSWORD` dan `KATALIS_FIXTURE_UNASSIGNED_PASSWORD` dapat mengganti kata sandi saat seed. Seed menetapkan ID Payload peninjau secara eksplisit di SQL privat. Akun Payload tidak dapat mengubah akun lain dalam mode ini. Pengajuan tidak terdaftar sebagai koleksi Payload dan tidak tersedia lewat REST/GraphQL bawaan.

## Skenario

Tenggat internal: **2099-01-05**, inklusif sampai pergantian hari WITA. Tenggat penyelenggara: **2099-01-10**. Jadwal uji memakai dua tanggal wajib hadir dari lomba terbit, **2099-01-15** dan **2099-01-16**. Jadwal seluruhnya fiktif.

| Pilihan | Penyisihan | Final | Keseluruhan |
| --- | --- | --- | --- |
| `uji-a` (Kelompok Uji A) | Tidak bentrok | Tidak bentrok | `clear` |
| `uji-b` (Kelompok Uji B) | Blok lab uji | Belum bisa dipastikan | `conflict` |
| `uji-c` (Kelompok Uji C) | Belum bisa dipastikan | Belum bisa dipastikan | `unknown` |

Katalog tersedia di `GET /api/katalis/v1/lomba` dan `GET /api/katalis/v1/lomba/uji-pengajuan-sekolah` di `http://127.0.0.1:3117`. Kirim `POST /api/katalis/v1/pengajuan` dari server KATALIS dengan `Authorization: Bearer <KATALIS_STUDENT_TOKEN>`, `Content-Type: application/json` dan body `{ action, session, slug, group? }`. `status` membaca status/struk sendiri; `submit` perlu grup untuk pengajuan baru. Respons `open` menyertakan `deadline`. Respons `saved` menyertakan `group`, `outcome`, dan `stages` (`{ name, date, outcome, reason }` per tahap) dari struk yang tersimpan saat pengiriman pertama. Pembacaan ulang dan pengiriman ulang mengembalikan hasil asli, termasuk hasil `conflict` dan `unknown` yang muncul bersama. Jika definisi tahap berubah dari fixture kanonis, pengajuan baru ditutup sampai seed dipulihkan.

Tes PostgreSQL (jalankan dari shell dengan environment di atas; hentikan pengujian interaktif saat tes mengubah tenggat sementara):

```powershell
$env:KATALIS_RUN_APPLICATION_PG_TEST = '1'
node --no-warnings --test tests/katalis-application.test.mjs tests/katalis-application-postgres.test.mjs
```
