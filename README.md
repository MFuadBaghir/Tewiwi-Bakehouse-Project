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
- Chatbot "Kak Wiwi": tombol bulat di pojok kanan bawah setiap halaman. Kak Wiwi adalah baker perempuan yang ceria, wajahnya memakai maskot Tewiwi. Ia membaca data toko (pesanan, omzet, produksi, stok, harga bahan) dan juga menjawab pertanyaan umum seputar baking. Memakai Groq (gratis), hanya membaca data (lihat bagian "Chatbot Kak Wiwi").
- Login dengan JWT. Tidak ada data pribadi pelanggan di database (hanya label pemesan dan kanal).

## Belum ada (tahap berikutnya)

- Model prediksi permintaan dan API inferensinya.
- Ringkasan otomatis terjadwal dengan Generative AI. Chatbot Kak Wiwi sudah ada, tetapi hanya menjawab saat ditanya.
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
- **Paket (Isi paket).** Produk paket seperti Paket Alit tidak perlu resep bahan sendiri. Tombol "Isi paket" di halaman Produk dipakai untuk memilih produk apa saja yang ada di dalam satu paket dan jumlahnya (boleh pecahan, misalnya 0,4 untuk isi versi mini). Aplikasi menyusun resep paket otomatis dari resep produk isinya (disimpan di `product_ingredients` seperti resep biasa), jadi biaya bahan, kebutuhan bahan di rekap produksi, pemakaian stok, omzet, dan laba paket memakai jalur hitung yang sama dengan produk lain. Bila resep atau harga bahan produk isi berubah, biaya paket ikut berubah. Syaratnya: produk isi harus sudah punya resep, paket di dalam paket belum didukung, produk yang masih jadi isi paket tidak bisa dihapus atau dikosongkan resepnya, dan resep paket tidak diketik manual (ubah lewat Isi paket).
- **Kebutuhan bahan.** Halaman Rekap produksi menjumlahkan resep x jumlah pesanan aktif (tanpa yang dibatalkan), membandingkannya dengan stok, memberi tanda bila ada yang kurang, dan menghitung perkiraan biaya bahan dengan harga pada tanggal kirim. Tombol "Catat pemakaian ke stok" membuat catatan "digunakan" sekali saja per jadwal. Bila ditekan lagi setelah ada pesanan tambahan, hanya selisihnya yang dicatat. Bila stok tidak cukup, tidak ada yang tercatat sama sekali.
- **Laba kotor** = estimasi omzet - biaya bahan. Biaya bahan dihitung dari pesanan yang masuk omzet (terkonfirmasi sampai selesai, per tanggal kirim), bukan dari belanja. Belanja bahan pada periode itu (uang keluar) ditampilkan terpisah karena bisa berbeda dari bahan yang terpakai.
- **Estimasi laba** (owner saja) = laba kotor - gaji. Gaji diambil dari total slip bulan yang tercakup (slip draft dan dibayar). Bila rentang tanggal hanya sebagian bulan, gaji dibagi per hari. Bulan yang belum punya slip untuk karyawan aktif ditandai "belum lengkap" supaya laba tidak terlihat lebih besar dari kenyataan.
- **Akun admin** melihat biaya bahan dan laba kotor, tetapi tidak melihat gaji, estimasi laba, dan ringkasan penggajian (server tidak mengirimkannya).
- **Belum termasuk**: sewa, listrik, kemasan, ongkos kirim, dan biaya lain. Estimasi laba di sini bukan laba akuntansi.
- Satuan bahan tidak bisa diubah setelah bahan punya riwayat, resep, atau harga (kode `UNIT_LOCKED`). Bahan yang dipakai resep tidak bisa dihapus (`INGREDIENT_IN_USE`).
- Data contoh: harga bahan dan resep di seed hanyalah angka karangan untuk demo. Harga tepung, mentega, dan telur sengaja dibuat naik pada belanja terakhir, dan harga gula punya satu catatan harian, supaya riwayat harga dan pengaruhnya ke biaya pesanan terlihat. Isi "Paket Alit" di seed (1 espresso brownies S + 0,4 dari tiap 6 varian roti, mendekati "11 roti kecil + brownies" pada menu) hanyalah asumsi demo: ubah lewat tombol "Isi paket" bila isi sebenarnya berbeda. Slip gaji bulan berjalan sengaja tidak dibuat di seed, jadi Omzet menampilkan peringatan "gaji belum lengkap" sampai Anda menekan "Buat slip gaji".

**Sudah menjalankan versi sebelumnya?** Hentikan backend, ganti filenya, lalu jalankan `npm run migrate` di folder `backend` (aman diulang). Bila versi lama Anda menyimpan satu harga per bahan, harga itu dipindahkan ke riwayat sebagai catatan harga bertanggal hari migrasi (hanya yang belum ada di riwayat belanja), lalu kolom lamanya (`ingredients.unit_cost`) dihapus. Buat cadangan database dulu bila datanya penting. Bahan yang belum pernah punya harga tampil "belum berharga" sampai harganya diisi. Untuk data contoh yang baru, jalankan `npm run seed -- --reset`.

**Memperbarui database yang sudah berisi data (versi dengan Isi paket).** Versi ini menambah satu tabel, `product_components`. Jalankan `npm run migrate` di folder `backend` (atau tempel isi `backend/sql/schema.sql` di SQL Editor Supabase lalu Run), lalu jalankan ulang `backend/sql/supabase-rls.sql` agar tabel barunya ikut terkunci. Untuk mengisi Paket Alit pada data yang sudah ada tanpa menghapus apa pun, tempel dan jalankan `backend/sql/isi-paket-alit.sql` di SQL Editor, atau isi lewat tombol "Isi paket" di halaman Produk.

## Chatbot Kak Wiwi (Groq)

Di pojok kanan bawah setiap halaman ada tombol bulat bergambar maskot Tewiwi. Klik untuk membuka percakapan dengan **Kak Wiwi**, baker perempuan yang ceria. Di ponsel, panelnya terbuka layar penuh. Tekan Esc atau tombol silang untuk menutup.

Kak Wiwi bisa dua hal:
- **Data toko.** Contoh: "berapa omzet minggu ini?", "bahan apa yang hampir habis?", "besok kirim apa saja?". Jawabannya diambil dari data aplikasi, dan di bawah jawaban muncul tautan "Sumber data" ke halaman terkait.
- **Pertanyaan umum.** Sapaan, tips baking, pengganti bahan, cara menyimpan roti, hitungan sederhana, pengetahuan umum, dan cara memakai aplikasi ini. Pertanyaan seperti ini dijawab langsung tanpa membaca data toko.

Kepribadiannya diatur di `buildSystemPrompt` (`backend/src/lib/chatTools.js`): memanggil pengguna "Kak", menyebut diri "aku", sesekali memakai perumpamaan dapur, tidak memakai emoji dan simbol hias, dan jujur bahwa ia asisten AI bila ditanya sungguh-sungguh. Nama tampilannya adalah konstanta `ASSISTANT_NAME` di berkas yang sama. Angka toko selalu berasal dari hasil fungsi, bukan karangan model; bila datanya tidak ada, Kak Wiwi mengatakannya.

**Cara kerjanya.** Browser mengirim pertanyaan ke backend (`POST /api/chat`). Backend meneruskannya ke model di Groq bersama daftar fungsi baca-saja. Bila model butuh data, ia meminta sebuah fungsi, backend menjalankannya ke database (memakai kode yang sama dengan halaman Omzet, Stok, Produksi, dan seterusnya, jadi angkanya sama), lalu hasilnya dikembalikan ke model untuk dirangkai menjadi jawaban. Satu pertanyaan memakai paling banyak 4 putaran. Model tidak pernah menulis SQL dan tidak punya akses langsung ke database.

Fungsi yang tersedia: ringkasan omzet dan laba, daftar pesanan, rekap produksi, jadwal kirim, stok bahan, riwayat harga bahan, serta produk dan margin. Semuanya hanya membaca. Chatbot tidak bisa membuat, mengubah, atau menghapus data, dan tes memastikan jumlah baris di tabel tidak berubah setelah semua fungsi dipanggil.

### Mengaktifkan

1. Buat kunci API di https://console.groq.com/keys (paket gratis, tanpa kartu kredit).
2. Di `backend/.env` isi `LLM_API_KEY=...` (salin dari `.env.example` bila belum ada).
3. Jalankan ulang backend. Kak Wiwi langsung aktif. Sebelum kunci diisi, panel chat hanya menampilkan petunjuk pengaktifan (untuk akun admin: minta owner mengaktifkan).

Kunci hanya dibaca backend. Jangan memasangnya di frontend (variabel berawalan `VITE_` ikut terkirim ke browser) dan jangan commit file `.env`. Bila kunci pernah bocor, hapus dan buat yang baru di console Groq.

| Variabel | Bawaan | Fungsi |
| --- | --- | --- |
| `LLM_API_KEY` | kosong | Kunci Groq. Kosong berarti fitur nonaktif. `GROQ_API_KEY` juga dikenali. |
| `LLM_BASE_URL` | `https://api.groq.com/openai/v1` | Alamat API. Penyedia lain yang kompatibel OpenAI bisa dipakai dengan mengganti tiga variabel `LLM_*`. |
| `LLM_MODEL` | `openai/gpt-oss-120b` | Model. Groq sudah mematikan `llama-3.3-70b-versatile` untuk paket gratis sejak 16 Agustus 2026, dan daftar model berubah berkala. Pilih yang mendukung tool use dan yang tersedia (serta diizinkan) di akun Anda. |
| `LLM_REASONING_EFFORT` | `low` untuk model `openai/gpt-oss-*`, kosong untuk model lain | Usaha berpikir (`low`, `medium`, `high`). `low` lebih cepat dan hemat token. Dikirim ke Groq hanya bila ada nilainya. |
| `CHAT_PER_MINUTE` | 3 | Pertanyaan per pengguna per menit. |
| `CHAT_PER_DAY` | 40 | Pertanyaan per hari untuk seluruh aplikasi. |
| `CHAT_INCLUDE_PAYROLL` | `false` | Lihat bagian data yang dikirim. |
| `LLM_TIMEOUT_MS`, `LLM_MAX_TOKENS` | 25000, 1000 | Batas waktu tunggu dan panjang jawaban. Model penalar memakai sebagian token untuk berpikir, jadi jangan diset terlalu kecil. |

### Batas gratis Groq

Batas paket gratis ditentukan Groq, berbeda per model dan akun, dan bisa berubah. Lihat angka akun Anda di console Groq (menu Limits). Sebuah situs pihak ketiga (dicek 24 November 2026) melaporkan paket gratis untuk `openai/gpt-oss-120b` sebesar 30 permintaan per menit, 1.000 per hari, 8.000 token per menit, dan 200.000 token per hari. Anggap itu perkiraan dan bandingkan dengan akun Anda. Satu pertanyaan data memakai 2 sampai 3 permintaan ke Groq, dan tiap permintaan membawa prompt sistem serta daftar fungsi (perkiraan kasar 2.000 token) ditambah hasil fungsi. Karena itu batas token per menit biasanya tercapai lebih dulu daripada batas permintaan, dan `CHAT_PER_MINUTE` serta `CHAT_PER_DAY` sengaja dibuat konservatif. Hasil fungsi juga dipadatkan (daftar dibatasi, maksimal sekitar 4.500 karakter) agar hemat token. Bila batas Groq tercapai, pengguna melihat pesan "batas pemakaian gratis sedang tercapai" dan bisa mencoba lagi sebentar kemudian.

Pembatas di aplikasi disimpan di memori proses. Bila server dimulai ulang hitungannya kembali nol, dan bila Anda menjalankan lebih dari satu proses, batasnya berlaku per proses. Batas Groq tetap menjadi batas akhir.

### Data yang dikirim ke Groq

Pertanyaan pengguna dan hasil fungsi yang dibutuhkan untuk menjawab dikirim ke Groq lewat internet. Yang **tidak** dikirim: catatan pesanan (teks bebas yang bisa berisi alamat atau nomor telepon), kontak dan alamat (aplikasi memang tidak menyimpannya), nama karyawan, dan rincian gaji. Data gaji dan laba bersih juga tidak dikirim secara bawaan, bahkan untuk owner. Owner bisa mengaktifkannya dengan `CHAT_INCLUDE_PAYROLL=true`; itu hanya menambah satu fungsi yang mengembalikan total gaji dan laba bersih (tanpa nama), dan hanya tersedia untuk akun owner. Akun admin tidak pernah mendapatkannya. Putuskan bersama Tewiwi apakah data keuangan boleh diproses layanan pihak ketiga sebelum mengaktifkannya.

### Memasang di hosting murah

Backend hanya membuat satu koneksi HTTPS keluar ke `api.groq.com`. Tidak perlu GPU atau RAM besar, jadi cocok untuk VPS atau hosting Node kecil (inilah alasan memilih Groq dibanding model lokal seperti Ollama).
- Isi `LLM_API_KEY` lewat pengaturan variabel lingkungan di hosting, bukan dengan mengunggah `.env`.
- Pastikan hosting mengizinkan koneksi keluar ke internet. Sebagian hosting gratis membatasi koneksi keluar ke daftar situs tertentu; bila begitu, pesan galat `CHAT_PROVIDER_UNREACHABLE` akan muncul.
- Aplikasi lainnya tetap berjalan tanpa chatbot bila kunci tidak diisi.
- Gunakan HTTPS, isi `JWT_SECRET` dengan string acak panjang, dan isi `CORS_ORIGIN` dengan alamat frontend.

### Kode galat chatbot

| Kode | Arti dan tindakan |
| --- | --- |
| `CHAT_NOT_CONFIGURED` (503) | `LLM_API_KEY` belum diisi. |
| `CHAT_PROVIDER_AUTH` (502) | Groq menolak kunci. Periksa atau buat kunci baru. |
| `CHAT_PROVIDER_REJECTED` (502) | Groq menolak permintaan, biasanya nama model salah atau sudah dihentikan. Pesannya memuat alasan dari Groq. Ganti `LLM_MODEL`. Daftar model yang bisa dipakai kunci Anda: `curl.exe https://api.groq.com/openai/v1/models -H "Authorization: Bearer KUNCI_ANDA"`. Periksa juga menu Limits di console Groq: bila project memakai daftar "Allowed Models", hanya model di daftar itu yang boleh dipakai. |
| `CHAT_PROVIDER_BUSY` (429) | Batas gratis Groq tercapai. Tunggu sebentar. |
| `CHAT_PROVIDER_UNREACHABLE` (502), `CHAT_TIMEOUT` (504) | Server tidak bisa menghubungi Groq atau Groq terlalu lama menjawab. |
| `CHAT_PROVIDER_ERROR` (502) | Groq sedang bermasalah atau jawabannya tidak dikenali. Coba lagi. |
| `CHAT_RATE_LIMITED`, `CHAT_DAILY_LIMIT` (429) | Batas pertanyaan di aplikasi (`CHAT_PER_MINUTE`, `CHAT_PER_DAY`). |

### Yang perlu diketahui

- **Panggilan ke Groq asli belum diuji dari lingkungan pengembangan ini** karena tidak ada kunci. Alur tool calling diuji penuh terhadap server tiruan yang meniru format API OpenAI/Groq (31 tes di `backend/test/chat.test.js`) dan di browser. Uji pertama dengan kunci Anda: tanyakan "berapa omzet bulan ini?" lalu bandingkan angkanya dengan halaman Estimasi omzet; tanyakan juga "pesanan apa yang menunggu?", "bahan apa yang menipis?", dan satu pertanyaan umum seperti "pengganti butter untuk brownies apa?". Gaya bicara Kak Wiwi ditentukan model, jadi kalimatnya bisa sedikit berbeda dari contoh.
- Model bahasa bisa salah merangkai kalimat atau salah menafsirkan pertanyaan. Angka berasal dari fungsi, tetapi tetap periksa angka penting di halaman terkait. Setiap jawaban menampilkan "Sumber data" berupa tautan ke halamannya.
- Model kecil kadang salah menyusun pemanggilan fungsi. Backend mencoba ulang sekali, dan argumen yang kacau ditolak dengan pesan yang dibaca model untuk memperbaiki dirinya.
- Percakapan hanya disimpan di tab browser (sessionStorage) dan hilang saat tab ditutup atau saat menekan tombol hapus percakapan di panel. Server tidak menyimpan riwayat percakapan.
- Menambah fungsi baru: tambahkan satu entri di `backend/src/lib/chatTools.js` (nama, deskripsi, skema argumen, dan fungsi `run` yang hanya membaca). Jaga hasilnya kecil dan jangan masukkan teks bebas atau data pribadi.

## Memasang di internet (Netlify, Render, Neon)

Susunannya: **frontend di Netlify, backend di Render, database PostgreSQL di Neon**. Ketiganya punya paket gratis, tetapi dengan batas yang berubah dari waktu ke waktu, jadi cek ulang di situs masing-masing:
- Render (web service gratis) tidur setelah 15 menit tanpa lalu lintas dan butuh sekitar satu menit untuk bangun. Database Postgres gratis milik Render kedaluwarsa setelah 30 hari, karena itu database dipilih di Neon.
- Neon gratis memberi 1 GB per project dan komputasinya tidur setelah 5 menit (bangun dalam hitungan detik).
- Netlify gratis memakai kredit bulanan. Setiap deploy production memakan kredit, jadi jangan deploy untuk setiap perubahan kecil.

Perintah di bawah memakai PowerShell (Windows). Di macOS atau Linux, tulis `DATABASE_URL="..." SEED_PASSWORD="..." npm run seed` dalam satu baris.

**1. Database (Neon).** Buat project (pilih wilayah Singapore atau yang terdekat), lalu salin connection string yang **bukan** "pooled", berakhiran `?sslmode=require`.

**2. Isi database dari laptop.** Seed membuat tabel, akun `owner` dan `admin`, dan data contoh. Pilih `SEED_PASSWORD` yang panjang, karena alamat situs ini nanti bisa dibuka siapa saja.

```powershell
cd backend
npm ci
$env:DATABASE_URL = "postgresql://...neon.tech/neondb?sslmode=require"
$env:SEED_PASSWORD = "kata-sandi-panjang-anda"
npm run seed
Remove-Item Env:DATABASE_URL, Env:SEED_PASSWORD
```

**3. Unggah kode ke GitHub** (repo private). Berkas `.env` sudah dikecualikan oleh `.gitignore`.

```powershell
git init
git add .
git commit -m "Tewiwi Smart Order"
git branch -M main
git remote add origin https://github.com/NAMA_ANDA/tewiwi-smart-order.git
git push -u origin main
```

**4. Backend (Render).** New, Web Service, pilih repo itu, lalu isi:

| Isian | Nilai |
| --- | --- |
| Root Directory | `backend` |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path | `/api/health` |

Environment variables:

| Nama | Nilai |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `DATABASE_URL` | connection string Neon (sama seperti langkah 2) |
| `JWT_SECRET` | string acak panjang, buat dengan `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `APP_TIMEZONE` | `Asia/Jakarta` |
| `LLM_API_KEY` | kunci Groq Anda |
| `LLM_MODEL` | `openai/gpt-oss-120b` |
| `CORS_ORIGIN` | diisi di langkah 6 |

Setelah deploy selesai, buka `https://NAMA-ANDA.onrender.com/api/health`. Hasilnya harus `{"status":"ok"}`. Tabel dibuat atau diperbarui otomatis setiap backend menyala.

**5. Frontend (Netlify).** Add new project, Import from Git, pilih repo yang sama, lalu isi:

| Isian | Nilai |
| --- | --- |
| Base directory | `frontend` |
| Build command | `npm run build` |
| Publish directory | `dist` |

Environment variables: `VITE_API_URL` = alamat backend Render (tanpa garis miring di belakang), dan `NODE_VERSION` = `22`. Berkas `frontend/public/_redirects` (sudah ada) membuat alamat seperti `/pesanan` tetap bisa dibuka langsung. `VITE_API_URL` ikut tertanam saat build, jadi bila alamat backend berubah, deploy ulang frontend.

**6. Hubungkan keduanya.** Salin alamat Netlify (`https://NAMA-ANDA.netlify.app`) ke `CORS_ORIGIN` di Render, persis, tanpa garis miring di belakang, lalu deploy ulang backend.

**7. Uji.** Buka situs Netlify, masuk dengan `owner` dan `SEED_PASSWORD` Anda, buka `/pesanan` lalu muat ulang halaman, dan tanya Kak Wiwi satu pertanyaan.

| Gejala | Penyebab dan tindakan |
| --- | --- |
| Halaman masuk lama atau gagal setelah lama tidak dipakai | Render sedang bangun (sekitar satu menit). Tunggu lalu coba lagi. |
| Konsol browser menyebut CORS | `CORS_ORIGIN` tidak persis sama dengan alamat Netlify (periksa `https`, huruf, dan garis miring di belakang). |
| 404 saat muat ulang halaman | `frontend/public/_redirects` tidak ikut ter-deploy. |
| "Nama pengguna atau kata sandi salah" | Seed belum dijalankan ke database Neon, atau kata sandinya beda dengan `SEED_PASSWORD`. |
| Frontend memanggil alamat yang salah | `VITE_API_URL` belum diisi saat build. Isi, lalu deploy ulang frontend. |
| Backend gagal start di Render | Lihat Logs. Penyebab umum: `DATABASE_URL` salah atau `JWT_SECRET` kosong. |
| Chat menolak model | Lihat tabel kode galat chatbot di atas. |

Yang belum ada untuk pemakaian sungguhan: pembuatan akun baru dan ganti kata sandi dari aplikasi (akun hanya dibuat oleh seed), dan pembatas percobaan masuk. Untuk uji coba, kata sandi yang kuat sudah cukup.

## Alternatif: Vercel dan Supabase

Susunan lain: **dua project Vercel** (satu untuk frontend, satu untuk backend) dan **database di Supabase**. Kodenya sama. Yang menambah: `backend/api/index.js` (pintu masuk fungsi serverless), `backend/vercel.json`, `frontend/vercel.json`, dan `backend/sql/supabase-rls.sql`. Bagian ini belum diuji di Vercel dan Supabase sungguhan, hanya pintu masuknya yang diuji secara lokal (`backend/test/vercel.test.js`).

Hal yang perlu diketahui:
- **Paket Hobby Vercel hanya untuk pemakaian pribadi nonkomersial.** Untuk uji coba dan demo capstone itu wajar. Bila Tewiwi memakainya untuk operasional usaha, perlu paket Pro. Baca ketentuan Vercel sebelum memutuskan.
- **Migrasi tidak jalan otomatis di Vercel.** Tabel dibuat atau diperbarui dari laptop dengan `npm run seed` atau `npm run migrate`. Ulangi `npm run migrate` setiap ada perubahan skema.
- **Supabase gratis menjeda project yang tidak aktif seminggu.** Data tetap ada. Pulihkan lewat dashboard Supabase.
- **Pembatas chat berada di memori tiap instance.** Di serverless, hitungannya bisa terpisah antar instance dan hilang saat instance berhenti. Batas dari Groq tetap menjadi batas akhir.
- **Koneksi database.** Backend di Vercel memakai **Transaction pooler** (port 6543). Dari laptop (seed dan migrasi) pakai **Session pooler** (port 5432). Jangan pakai "Direct connection": gratisnya hanya IPv6, sedangkan Vercel dan sebagian jaringan rumah hanya IPv4. Sertifikat pooler Supabase tidak dikenali penyimpanan sertifikat bawaan Node, jadi akhiri string dengan `?sslmode=no-verify` (koneksi tetap terenkripsi tetapi identitas server tidak diperiksa). Bila kata sandi database memuat karakter khusus, ubah ke bentuk URL atau pilih kata sandi tanpa simbol.

Perintah memakai PowerShell (Windows).

**1. Supabase.** New project (wilayah Singapore), catat kata sandi database. Klik Connect dan salin dua string: Session pooler (port 5432) dan Transaction pooler (port 6543). Keduanya berbentuk `postgresql://postgres.REF:KATA_SANDI@aws-0-ap-southeast-1.pooler.supabase.com:PORT/postgres`.

**2. Isi database dari laptop** (pakai string Session pooler):

```powershell
cd backend
npm ci
$env:DATABASE_URL = "postgresql://postgres.REF:KATA_SANDI@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=no-verify"
$env:SEED_PASSWORD = "kata-sandi-panjang-anda"
npm run seed
Remove-Item Env:DATABASE_URL, Env:SEED_PASSWORD
```

**3. Kunci tabel dari Data API Supabase.** Buka SQL Editor di Supabase, tempel isi `backend/sql/supabase-rls.sql`, lalu Run. Semua baris hasilnya harus `true`. Tanpa ini, tabel (termasuk hash kata sandi dan data gaji) bisa dibaca lewat Data API bagi siapa pun yang memegang kunci anon project.

**4. Unggah kode ke GitHub** (langkah 3 pada bagian Netlify, Render, Neon di atas).

**5. Backend di Vercel.** Add New, Project, pilih repo, lalu:

| Isian | Nilai |
| --- | --- |
| Root Directory | `backend` |
| Framework Preset | Other (sudah diatur di `vercel.json`) |

Environment variables (centang Production dan Preview):

| Nama | Nilai |
| --- | --- |
| `DATABASE_URL` | string Transaction pooler (port 6543), berakhiran `?sslmode=no-verify` |
| `JWT_SECRET` | acak panjang (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `APP_TIMEZONE` | `Asia/Jakarta` |
| `LLM_API_KEY` | kunci Groq |
| `LLM_MODEL` | `openai/gpt-oss-120b` |
| `CORS_ORIGIN` | diisi di langkah 7 |

Setelah deploy, buka `https://NAMA-BACKEND.vercel.app/api/health`. Hasilnya harus `{"status":"ok"}`. Bila yang tampil halaman masuk Vercel, matikan Vercel Authentication di Settings, Deployment Protection.

**6. Frontend di Vercel.** Add New, Project, repo yang sama, Root Directory `frontend` (preset Vite terdeteksi otomatis). Environment variable: `VITE_API_URL` = alamat backend (tanpa garis miring di belakang). `frontend/vercel.json` membuat alamat seperti `/pesanan` tetap bisa dibuka langsung.

**7. Hubungkan keduanya.** Isi `CORS_ORIGIN` di project backend dengan alamat frontend (persis, tanpa garis miring di belakang), lalu Redeploy backend (perubahan variabel baru berlaku pada deploy berikutnya).

**8. Uji.** Masuk, buka `/pesanan` lalu muat ulang, dan tanya Kak Wiwi.

| Gejala | Penyebab dan tindakan |
| --- | --- |
| Galat 500 saat masuk, log menyebut koneksi | `DATABASE_URL` salah, atau memakai Direct connection (IPv6). Pakai Transaction pooler. |
| Log menyebut self-signed certificate | Lupa `?sslmode=no-verify` pada `DATABASE_URL`. |
| Log menyebut relation does not exist | Seed atau migrasi belum dijalankan ke database ini. |
| Log menyebut tenant or user not found | Nama pengguna harus `postgres.REF` (bukan `postgres`) pada string pooler. |
| Konsol browser menyebut CORS | `CORS_ORIGIN` tidak persis sama dengan alamat frontend, atau belum Redeploy. |
| Backend gagal start dengan pesan JWT_SECRET | `JWT_SECRET` belum diisi untuk lingkungan Production. |
| Koneksi ditolak setelah lama tidak dipakai | Project Supabase dijeda. Pulihkan di dashboard. |

## Pengujian backend

```bash
cd backend
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/tewiwi_test npm test
```

Nama database uji harus mengandung kata `test` karena pengujian mengosongkan skema `public`.
Ada 82 tes (48 di `api.test.js`, 31 di `chat.test.js`, dan 3 di `vercel.test.js`). Rincian 47 tes pertama (tes ke-48 memastikan galat koneksi database yang menganggur tidak menghentikan proses): autentikasi, produk, perhitungan nilai pesanan, validasi, kapasitas dan alternatif jadwal,
ubah dan batalkan pesanan, rekap produksi dan H-2, ledger stok, omzet, dashboard, serta akses khusus owner,
perhitungan slip gaji, penguncian setelah dibayar, dan ringkasan penggajian. Tujuh belas tes terakhir khusus keterkaitan:
riwayat harga dari belanja dan catatan harian, biaya pesanan yang mengikuti harga pada tanggal kirim (termasuk harga yang naik di tengah periode),
resep ke biaya bahan, pesanan ke omzet dan laba, kebutuhan dan pencatatan pemakaian bahan,
gaji ke estimasi laba (termasuk pembagian per hari), angka yang sama di Omzet, Ringkasan, dan Penggajian, serta migrasi dari versi lama. Hasil hitungan
di tes ditulis dari hitungan tangan, bukan dari kode yang diuji.

Tiga puluh satu tes di `chat.test.js` memakai PostgreSQL sungguhan dan server tiruan bergaya OpenAI: alur tool calling dan id pemanggilan, angka yang diterima model sama dengan API aplikasi (dengan hitungan tangan), catatan pesanan tidak dikirim, hak akses owner dan admin serta data gaji, fungsi karangan model ditolak, argumen kacau, batas laju (menit, hari, pengembalian jatah), galat 401, 404, 429, 503, timeout dan `tool_use_failed`, pembersihan jawaban (termasuk emoji, tanda pisah, dan panah), persona Kak Wiwi di prompt, pertanyaan umum yang dijawab tanpa memanggil fungsi, pertanyaan campuran, model bawaan dan parameter `reasoning_effort`, petunjuk bila model sudah dihentikan Groq, dan bahwa tidak ada data yang berubah.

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
| POST | /chat | Kak Wiwi: kirim riwayat percakapan (maksimal 12 pesan), jawaban dirangkai model dari fungsi baca-saja |
| GET | /chat/status | Chatbot aktif atau tidak, nama asisten, model, sisa jatah pertanyaan, dan fungsi yang tersedia untuk akun ini |
| GET, POST | /employees | Daftar dan tambah karyawan (owner saja, `?active=true`) |
| PUT, DELETE | /employees/:id | Ubah dan hapus karyawan (hapus ditolak bila sudah punya slip) |
| GET | /payroll?period=YYYY-MM | Slip, ringkasan, dan karyawan yang belum dibuatkan slip (owner saja) |
| POST | /payroll/generate | Buat slip draft untuk semua karyawan yang berhak pada satu bulan |
| PUT, DELETE | /payroll/:id | Ubah (hari kerja, tunjangan, bonus, potongan, catatan) dan hapus slip draft |
| POST | /payroll/:id/pay, /payroll/pay-all, /payroll/:id/reopen | Tandai dibayar, bayar semua satu bulan, buka kembali |

Format kesalahan: `{ "error": { "code", "message", "details" } }`. Kode yang sering muncul:
`CAPACITY_EXCEEDED`, `INVALID_TRANSITION`, `ORDER_LOCKED`, `INSUFFICIENT_STOCK`, `VALIDATION_ERROR`,
`FORBIDDEN`, `PAYROLL_LOCKED`, `PAYROLL_INCOMPLETE`, `UNIT_LOCKED`, `INGREDIENT_IN_USE`, `INGREDIENT_INACTIVE`,
`NOT_A_PURCHASE`, `NOTHING_TO_RECORD`, `PRICE_NOT_FOUND`, dan `CHAT_*` (lihat bagian chatbot).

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
13. Chatbot memakai layanan pihak ketiga (Groq), jadi pertanyaan dan hasil data yang dibutuhkan keluar dari server Tewiwi. Perlu persetujuan Tewiwi, terutama bila data gaji dan laba bersih ingin diaktifkan.

## Tema, logo, dan maskot

Warna aplikasi mengikuti logo resmi Tewiwi Bakehouse: biru tua `#0441a5` untuk garis tepi dan tombol utama, biru muda `#9cc9eb` untuk isian huruf, serta latar putih dan biru sangat pucat. Warna hangat (kuning roti dan cokelat) hanya dipakai sebagai penanda peringatan, misalnya kapasitas hampir penuh, banner persiapan H-2, dan stok menipis.
Font Fredoka untuk judul dan DM Sans untuk isi. Semua warna ada sebagai variabel CSS di bagian atas `frontend/src/styles.css`, jadi mudah disesuaikan bila Tewiwi mengubah identitas visualnya.

Logo dan maskot berasal dari berkas logo resmi yang diberikan Tewiwi. Berkas itu hanya dipotong, diperkecil, dan dikompres, tidak digambar ulang:
- `frontend/src/assets/tewiwi-logo.png`: logo lengkap dengan maskot (halaman masuk).
- `frontend/src/assets/tewiwi-wordmark.png`: tulisan "téwiwi bakehouse" saja (menu samping dan bilah atas di ponsel).
- `frontend/src/assets/tewiwi-mascot.png`: wajah maskot (tombol chat, avatar Kak Wiwi, dan tampilan data kosong).
- `frontend/public/favicon.png` dan `apple-touch-icon.png`: ikon tab dan layar utama.

Aset ini milik Tewiwi, jadi pakai hanya untuk keperluan Tewiwi. Bila Tewiwi punya berkas vektor (SVG) atau PNG beresolusi lebih tinggi, ganti berkas di atas dengan nama yang sama.
