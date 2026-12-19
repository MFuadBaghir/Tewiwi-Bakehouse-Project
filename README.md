# Tewiwi Bakehouse - Smart Order, Production & Revenue Monitoring

Prototipe dashboard admin untuk UMKM Tewiwi Bakehouse (Capstone Asah 2026, tim A26-CS310).
Frontend dan backend dipisah dalam dua folder yang berjalan sendiri-sendiri.

```
tewiwi-smart-order/
  backend/    REST API (Node.js, Express, PostgreSQL)
  frontend/   Dashboard admin (React, Vite)
  docker-compose.yml   PostgreSQL untuk pengembangan lokal
```

## Yang sudah ada

- Pencatatan pesanan (Tally, WhatsApp, lainnya) dengan nilai pesanan otomatis: jumlah x harga satuan.
- Harga disimpan pada pesanan saat dicatat, jadi mengubah harga produk tidak mengubah omzet pesanan lama.
- Kapasitas per tanggal kirim. Pesanan yang melebihi sisa kapasitas ditolak (HTTP 409) dan API menawarkan sampai 5 tanggal lain yang masih muat.
- Penanda persiapan H-2 dan rekap produksi per tanggal kirim (pesanan dibatalkan tidak dihitung).
- Alur status: menunggu, terkonfirmasi, diproduksi, dikirim, selesai, atau dibatalkan. Pesanan hanya bisa diubah saat menunggu atau terkonfirmasi.
- Stok bahan berbasis catatan keluar masuk (ledger). Saldo selalu dihitung, bukan diketik. Stok tidak boleh minus.
- Estimasi omzet berdasarkan tanggal kirim, hanya dari pesanan terkonfirmasi sampai selesai. Pesanan menunggu dan dibatalkan ditampilkan terpisah.
- Karyawan dan penggajian (khusus akun owner, lihat bagian di bawah).
- Login dengan JWT. Tidak ada data pribadi pelanggan di database (hanya label pemesan dan kanal).

## Belum ada (tahap berikutnya)

- Model prediksi permintaan dan API inferensinya.
- Ringkasan otomatis dengan Generative AI.
- Perhitungan komisi otomatis. Aturannya belum dikonfirmasi Tim Asah, jadi komisi untuk sementara diisi manual pada kolom bonus atau komisi di slip gaji.

## Menjalankan secara lokal

Kebutuhan: Node.js 20 atau lebih baru, PostgreSQL 16 (atau Docker).

### 1. Database

```bash
docker compose up -d
```

Tanpa Docker, buat database `tewiwi` di PostgreSQL sendiri lalu sesuaikan `DATABASE_URL` di langkah berikutnya.

### 2. Backend (port 4000)

```bash
cd backend
cp .env.example .env        # lalu ganti JWT_SECRET
npm install
npm run migrate             # membuat tabel
npm run seed                # data contoh (tambahkan -- --reset untuk mengulang dari awal)
npm run dev
```

Akun demo hasil seed: `owner` dan `admin`, kata sandi `tewiwi-demo` (ubah lewat `SEED_PASSWORD`).
Seluruh data hasil seed adalah data contoh, bukan data asli Tewiwi.

### 3. Frontend (port 5173)

```bash
cd frontend
npm install
npm run dev
```

Buka http://localhost:5173. Saat pengembangan, permintaan `/api` diteruskan ke backend lewat proxy Vite
(ubah dengan `VITE_PROXY_TARGET`). Untuk production, isi `VITE_API_URL` dengan alamat backend lalu jalankan
`npm run build`; hasilnya ada di `frontend/dist` dan bisa dilayani oleh hosting statis apa pun.
Pastikan `CORS_ORIGIN` di backend berisi alamat frontend tersebut.

## Karyawan dan penggajian

Menu **Karyawan** dan **Penggajian** hanya muncul untuk akun `owner`. Akun `admin` tidak melihat menunya dan API-nya
menjawab 403, jadi data gaji tidak bocor walau alamatnya diketik langsung.

- Karyawan punya jabatan, tanggal mulai bekerja, dan jenis gaji: **bulanan** (gaji tetap) atau **harian** (upah per hari dikali hari kerja).
- Slip gaji dibuat per bulan dengan tombol "Buat slip gaji" untuk semua karyawan aktif yang sudah mulai bekerja pada bulan itu. Tombol ini aman ditekan berulang, slip tidak akan ganda.
- Tiap slip memuat gaji pokok, tunjangan, bonus atau komisi, dan potongan. Total diterima dihitung dari komponen tersebut, tidak diketik.
- Nama, jabatan, dan tarif disalin ke slip saat slip dibuat. Mengubah tarif karyawan tidak mengubah slip lama.
- Slip yang sudah ditandai dibayar terkunci. Koreksi dilakukan dengan "Buka kembali". Slip bertotal Rp0 tidak bisa ditandai dibayar.
- Ringkasan bulan: total, sudah dibayar, belum dibayar, dan perbandingan kasar terhadap estimasi omzet (bukan laba).
- Aplikasi hanya mencatat pembayaran. Uangnya dibayarkan di luar aplikasi.
- Sengaja tidak menyimpan nomor rekening, telepon, alamat, atau nomor identitas.

**Sudah pernah menjalankan versi sebelumnya?** Jalankan `npm run migrate` lagi di folder `backend` untuk membuat tabel baru.
Untuk mengisi karyawan contoh, jalankan `npm run seed -- --reset` (ini mengosongkan seluruh data contoh lalu mengisinya ulang).

### Pengujian backend

```bash
cd backend
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/tewiwi_test npm test
```

Nama database uji harus mengandung kata `test` karena pengujian mengosongkan skema `public`.
Ada 30 tes: autentikasi, produk, perhitungan nilai pesanan, validasi, kapasitas dan alternatif jadwal,
ubah dan batalkan pesanan, rekap produksi dan H-2, ledger stok, omzet, dashboard, serta akses khusus owner,
perhitungan slip gaji, penguncian setelah dibayar, dan ringkasan penggajian.

## Ringkasan API

Semua alamat di bawah `/api` memerlukan header `Authorization: Bearer <token>` kecuali login dan health.

| Metode | Alamat | Fungsi |
| --- | --- | --- |
| POST | /auth/login | Masuk, mengembalikan token |
| GET | /auth/me | Data pengguna aktif |
| GET | /health | Cek server |
| GET, POST | /products | Daftar dan tambah produk (`?active=true`) |
| PUT, DELETE | /products/:id | Ubah dan hapus produk |
| GET, POST | /schedules | Jadwal kirim beserta kapasitas terpakai dan penanda H-2 (`?upcoming=true`) |
| PUT, DELETE | /schedules/:id | Ubah (kapasitas, buka tutup) dan hapus jadwal |
| GET, POST | /orders | Daftar (`status`, `schedule_id`, `from`, `to`, `q`) dan catat pesanan |
| GET, PUT | /orders/:id | Detail dan ubah pesanan |
| PATCH | /orders/:id/status | Ubah status sesuai alur yang diizinkan |
| POST | /orders/:id/cancel | Batalkan pesanan |
| GET | /production?date=YYYY-MM-DD | Rekap produksi satu tanggal kirim |
| GET, POST | /ingredients | Bahan dan saldo stok |
| PUT, DELETE | /ingredients/:id | Ubah dan hapus bahan |
| GET, POST | /ingredients/:id/movements | Riwayat dan catat stok masuk, keluar, digunakan, terbuang |
| GET | /revenue?from&to | Estimasi omzet per periode tanggal kirim |
| GET | /dashboard | Ringkasan halaman utama |
| GET, POST | /employees | Daftar dan tambah karyawan (owner saja, `?active=true`) |
| PUT, DELETE | /employees/:id | Ubah dan hapus karyawan (hapus ditolak bila sudah punya slip) |
| GET | /payroll?period=YYYY-MM | Slip, ringkasan, dan karyawan yang belum dibuatkan slip (owner saja) |
| POST | /payroll/generate | Buat slip draft untuk semua karyawan yang berhak pada satu bulan |
| PUT, DELETE | /payroll/:id | Ubah (hari kerja, tunjangan, bonus, potongan, catatan) dan hapus slip draft |
| POST | /payroll/:id/pay, /payroll/pay-all, /payroll/:id/reopen | Tandai dibayar, bayar semua satu bulan, buka kembali |

Format kesalahan: `{ "error": { "code", "message", "details" } }`. Kode yang sering muncul:
`CAPACITY_EXCEEDED`, `INVALID_TRANSITION`, `ORDER_LOCKED`, `INSUFFICIENT_STOCK`, `VALIDATION_ERROR`,
`FORBIDDEN`, `PAYROLL_LOCKED`, `PAYROLL_INCOMPLETE`.

## Asumsi yang perlu dikonfirmasi ke Tewiwi

1. Paket Alit memakai 1 unit kapasitas. Bila isinya beberapa roti, ubah "Unit kapasitas" di halaman Produk.
2. Kapasitas dihitung per tanggal kirim, bukan per produk. Angka kapasitas contoh (30 sampai 40) hanya tebakan.
3. Persiapan dimulai H-2 sebelum tanggal kirim.
4. Estimasi omzet dihitung berdasarkan tanggal kirim dan bukan berarti uang sudah diterima atau laba.
5. Peran `owner` dan `admin` punya hak yang sama, kecuali karyawan dan penggajian yang hanya untuk `owner`.
6. Pesanan baru dari Tally dicatat manual. Integrasi otomatis belum dibuat.
7. Gaji bulanan dibayar penuh tanpa hitungan prorata. Karyawan yang masuk di tengah bulan perlu disesuaikan lewat kolom potongan.
8. Komisi karyawan diisi manual sampai aturannya jelas. Tunjangan dan potongan juga manual.

## Tema

Palet diambil dari akun Instagram tewiwi.house: biru tinta, biru kobalt, biru pucat, krem, dan cokelat kerak roti.
Font Fredoka untuk judul dan DM Sans untuk isi. Logo dan karakter asli Tewiwi tidak disalin. Ilustrasi di aplikasi
dibuat sendiri. Ganti dengan aset resmi bila Tewiwi memberikannya.
