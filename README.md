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
- Harga bahan, catatan belanja, resep produk, dan biaya bahan (HPP) per produk. Semuanya menyambung ke laba di halaman Omzet dan Ringkasan (lihat bagian "Harga bahan, resep, dan laba").
- Kebutuhan bahan per tanggal kirim dihitung dari resep dan pesanan, lengkap dengan tombol untuk mencatat pemakaian ke stok.
- Karyawan dan penggajian (khusus akun owner, lihat bagian di bawah). Total gaji ikut mengurangi estimasi laba.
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

## Harga bahan, resep, dan laba

Alur datanya satu arah supaya angkanya tidak berbeda antar halaman:

1. Belanja bahan dan catatan harga (halaman Stok bahan) membentuk riwayat harga per satuan bahan, per tanggal.
2. Resep produk (halaman Produk): biaya bahan per produk = jumlah bahan x harga per satuan pada tanggal kirim pesanan.
3. Pesanan (halaman Pesanan) menentukan berapa produk yang terjual.
4. Omzet - biaya bahan = laba kotor.
5. Laba kotor - gaji (halaman Penggajian, hanya owner) = estimasi laba.

- **Harga bahan berubah per tanggal.** Harga barang fluktuatif, jadi harga tidak disimpan sebagai satu angka. Ada dua cara mencatatnya, dan keduanya masuk ke satu riwayat harga per bahan:
  1. **Belanja (restock).** Catat belanja dengan *total harga*. Aplikasi menghitung harga per satuan (contoh: 10 kg garam, total Rp130.000, menjadi Rp13.000 per kg) dan menjadikannya titik harga pada tanggal belanja. Tidak perlu mencatat harga dua kali.
  2. **Catatan harga harian.** Klik harga di daftar Stok bahan lalu isi "Catat harga baru" (tanggal dan harga), misalnya setelah cek harga pasar pagi ini. Satu bahan hanya punya satu catatan manual per tanggal, mencatat lagi pada tanggal yang sama menggantinya.
  Harga pada suatu tanggal adalah harga terakhir yang tercatat sampai tanggal itu. Bila dua catatan jatuh di tanggal yang sama, yang dimasukkan belakangan yang berlaku. Belanja susulan bertanggal lama masuk ke riwayat tanpa menimpa harga yang lebih baru. Harga di catatan belanja bisa dikoreksi, dan catatan manual bisa dihapus. Tanggal harga tidak boleh di masa depan.
- **Biaya pesanan mengikuti harga pada tanggal kirim.** Pesanan yang dikirim minggu lalu dihitung dengan harga minggu lalu, sedangkan pesanan mendatang memakai harga terbaru. Jadi kenaikan harga hari ini tidak mengubah laba pesanan yang sudah lewat. Bila sebuah bahan belum punya harga sampai tanggal itu (misalnya pesanan lama, harga baru dicatat belakangan), dipakai harga paling awal yang tercatat supaya biayanya tidak kosong. Harga yang belum pernah dicatat sama sekali ditandai "belum lengkap", bukan dianggap gratis.
- **Daftar Produk dan editor resep** menampilkan biaya bahan dengan harga terkini (catatan paling baru).
- **Resep.** Tombol "Resep" di halaman Produk. Isi bahan dan jumlahnya untuk 1 produk, dalam satuan bahan itu. Biaya bahan dan margin langsung tampil. Produk tanpa resep atau dengan bahan yang belum berharga ditandai dan tidak diberi margin, bukan dianggap gratis.
- **Kebutuhan bahan.** Halaman Rekap produksi menjumlahkan resep x jumlah pesanan aktif (tanpa yang dibatalkan), membandingkannya dengan stok, memberi tanda bila ada yang kurang, dan menghitung perkiraan biaya bahan dengan harga pada tanggal kirim. Tombol "Catat pemakaian ke stok" membuat catatan "digunakan" sekali saja per jadwal. Bila ditekan lagi setelah ada pesanan tambahan, hanya selisihnya yang dicatat. Bila stok tidak cukup, tidak ada yang tercatat sama sekali.
- **Laba kotor** = estimasi omzet - biaya bahan. Biaya bahan dihitung dari pesanan yang masuk omzet (terkonfirmasi sampai selesai, per tanggal kirim), bukan dari belanja. Belanja bahan pada periode itu (uang keluar) ditampilkan terpisah karena bisa berbeda dari bahan yang terpakai.
- **Estimasi laba** (owner saja) = laba kotor - gaji. Gaji diambil dari total slip bulan yang tercakup (slip draft dan dibayar). Bila rentang tanggal hanya sebagian bulan, gaji dibagi per hari. Bulan yang belum punya slip untuk karyawan aktif ditandai "belum lengkap" supaya laba tidak terlihat lebih besar dari kenyataan.
- **Akun admin** melihat biaya bahan dan laba kotor, tetapi tidak melihat gaji, estimasi laba, dan ringkasan penggajian (server tidak mengirimkannya).
- **Belum termasuk**: sewa, listrik, kemasan, ongkos kirim, dan biaya lain. Estimasi laba di sini bukan laba akuntansi.
- Satuan bahan tidak bisa diubah setelah bahan punya riwayat, resep, atau harga (kode `UNIT_LOCKED`). Bahan yang dipakai resep tidak bisa dihapus (`INGREDIENT_IN_USE`).
- Data contoh: harga bahan dan resep di seed hanyalah angka karangan untuk demo. Harga tepung, mentega, dan telur sengaja dibuat naik pada belanja terakhir, dan harga gula punya satu catatan harian, supaya riwayat harga dan pengaruhnya ke biaya pesanan terlihat. "Paket Alit" sengaja dibiarkan tanpa resep untuk memperlihatkan peringatannya, karena isi paketnya belum dikonfirmasi. Slip gaji bulan berjalan sengaja tidak dibuat di seed, jadi Omzet menampilkan peringatan "gaji belum lengkap" sampai Anda menekan "Buat slip gaji".

**Sudah menjalankan versi sebelumnya?** Hentikan backend, ganti filenya, lalu jalankan `npm run migrate` di folder `backend` (aman diulang). Bila versi lama Anda menyimpan satu harga per bahan, harga itu dipindahkan ke riwayat sebagai catatan harga bertanggal hari migrasi (hanya yang belum ada di riwayat belanja), lalu kolom lamanya (`ingredients.unit_cost`) dihapus. Buat cadangan database dulu bila datanya penting. Bahan yang belum pernah punya harga tampil "belum berharga" sampai harganya diisi. Untuk data contoh yang baru, jalankan `npm run seed -- --reset`.

## Pengujian backend

```bash
cd backend
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/tewiwi_test npm test
```

Nama database uji harus mengandung kata `test` karena pengujian mengosongkan skema `public`.
Ada 47 tes: autentikasi, produk, perhitungan nilai pesanan, validasi, kapasitas dan alternatif jadwal,
ubah dan batalkan pesanan, rekap produksi dan H-2, ledger stok, omzet, dashboard, serta akses khusus owner,
perhitungan slip gaji, penguncian setelah dibayar, dan ringkasan penggajian. Tujuh belas tes terakhir khusus keterkaitan:
riwayat harga dari belanja dan catatan harian, biaya pesanan yang mengikuti harga pada tanggal kirim (termasuk harga yang naik di tengah periode),
resep ke biaya bahan, pesanan ke omzet dan laba, kebutuhan dan pencatatan pemakaian bahan,
gaji ke estimasi laba (termasuk pembagian per hari), angka yang sama di Omzet, Ringkasan, dan Penggajian, serta migrasi dari versi lama. Hasil hitungan
di tes ditulis dari hitungan tangan, bukan dari kode yang diuji.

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
| GET, POST | /ingredients | Bahan, saldo stok, harga terkini (dengan tanggal dan perubahan), dan nilai stok |
| PUT, DELETE | /ingredients/:id | Ubah dan hapus bahan (harga diubah lewat belanja atau /prices) |
| GET, POST | /ingredients/:id/movements | Riwayat dan catat stok masuk (dengan total harga belanja), keluar, digunakan, terbuang |
| PATCH | /ingredients/:id/movements/:movementId | Koreksi total harga pada catatan belanja |
| GET, POST | /ingredients/:id/prices | Riwayat harga bahan (belanja dan catatan manual) dan catat harga pada suatu tanggal |
| DELETE | /ingredients/:id/prices/:priceId | Hapus catatan harga manual (harga dari belanja dikoreksi lewat catatan belanja) |
| GET | /ingredients/purchases?from&to | Daftar belanja bahan pada periode dan totalnya |
| GET, PUT | /products/:id/recipe | Baca dan ganti resep (bahan dan jumlah per 1 produk) |
| POST | /production/consume | Catat pemakaian bahan satu tanggal kirim ke stok (hanya selisih yang belum tercatat) |
| GET | /revenue?from&to | Estimasi omzet, biaya bahan, laba kotor, dan (owner saja) gaji serta estimasi laba per periode tanggal kirim (maksimal 36 bulan) |
| GET | /dashboard | Ringkasan halaman utama |
| GET, POST | /employees | Daftar dan tambah karyawan (owner saja, `?active=true`) |
| PUT, DELETE | /employees/:id | Ubah dan hapus karyawan (hapus ditolak bila sudah punya slip) |
| GET | /payroll?period=YYYY-MM | Slip, ringkasan, dan karyawan yang belum dibuatkan slip (owner saja) |
| POST | /payroll/generate | Buat slip draft untuk semua karyawan yang berhak pada satu bulan |
| PUT, DELETE | /payroll/:id | Ubah (hari kerja, tunjangan, bonus, potongan, catatan) dan hapus slip draft |
| POST | /payroll/:id/pay, /payroll/pay-all, /payroll/:id/reopen | Tandai dibayar, bayar semua satu bulan, buka kembali |

Format kesalahan: `{ "error": { "code", "message", "details" } }`. Kode yang sering muncul:
`CAPACITY_EXCEEDED`, `INVALID_TRANSITION`, `ORDER_LOCKED`, `INSUFFICIENT_STOCK`, `VALIDATION_ERROR`,
`FORBIDDEN`, `PAYROLL_LOCKED`, `PAYROLL_INCOMPLETE`, `UNIT_LOCKED`, `INGREDIENT_IN_USE`, `INGREDIENT_INACTIVE`,
`NOT_A_PURCHASE`, `NOTHING_TO_RECORD`, `PRICE_NOT_FOUND`.

## Asumsi yang perlu dikonfirmasi ke Tewiwi

1. Paket Alit memakai 1 unit kapasitas. Bila isinya beberapa roti, ubah "Unit kapasitas" di halaman Produk.
2. Kapasitas dihitung per tanggal kirim, bukan per produk. Angka kapasitas contoh (30 sampai 40) hanya tebakan.
3. Persiapan dimulai H-2 sebelum tanggal kirim.
4. Estimasi omzet dihitung berdasarkan tanggal kirim dan bukan berarti uang sudah diterima atau laba.
5. Peran `owner` dan `admin` punya hak yang sama, kecuali karyawan, penggajian, gaji dalam laba, dan estimasi laba yang hanya untuk `owner`.
6. Pesanan baru dari Tally dicatat manual. Integrasi otomatis belum dibuat.
7. Pada slip, gaji bulanan dibayar penuh tanpa hitungan prorata. Karyawan yang masuk di tengah bulan perlu disesuaikan lewat kolom potongan. (Hanya saat menghitung laba untuk rentang sebagian bulan, total gaji bulan itu dibagi per hari.)
8. Komisi karyawan diisi manual sampai aturannya jelas. Tunjangan dan potongan juga manual.
9. Resep dan harga bahan di data contoh hanya angka karangan. Tewiwi perlu mengisi resep dan harga yang sebenarnya, termasuk susut atau bahan yang terbuang saat produksi.
10. Harga bahan pada suatu tanggal = harga terakhir yang tercatat sampai tanggal itu (metode "harga beli terakhir"). Ini belum memakai rata-rata tertimbang atau FIFO per batch belanja, jadi stok sisa dari belanja lama tetap dihitung dengan harga belanja terbaru yang berlaku pada tanggal kirim. Bila Tewiwi butuh biaya per batch, itu pengembangan terpisah.
11. Tanggal yang dipakai untuk biaya pesanan adalah tanggal kirim (sama dengan dasar omzet), bukan tanggal bahan dibeli atau dipakai.
12. Biaya lain (sewa, listrik, kemasan, ongkos kirim, komisi platform) belum dihitung dalam laba.

## Tema

Palet diambil dari akun Instagram tewiwi.house: biru tinta, biru kobalt, biru pucat, krem, dan cokelat kerak roti.
Font Fredoka untuk judul dan DM Sans untuk isi. Logo dan karakter asli Tewiwi tidak disalin. Ilustrasi di aplikasi
dibuat sendiri. Ganti dengan aset resmi bila Tewiwi memberikannya.
