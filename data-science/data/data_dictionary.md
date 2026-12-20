# Kamus Data (Data Dictionary) — Tewiwi Bakehouse

Dokumen ini menjelaskan struktur, tipe data, aturan bisnis, dan relasi antar tabel pada dataset operasional bersih (`data/cleaned/`), fitur pemodelan (`demand_features.csv`), serta tabel rekonsiliasi (`outputs/`) untuk **Tewiwi Bakehouse**.

> **Catatan Privasi & Sumber Data:**  
> Katalog 16 produk, harga, dan jadwal pengiriman (Selasa/Jumat) mengacu pada data aktual Tewiwi Bakehouse, sedangkan seluruh riwayat transaksi pesanan dan mutasi stok merupakan data sintetis (`seed=2026`, 100% Non-PII tanpa data pribadi pelanggan).

---

## Ringkasan Relasi Antar Tabel

- `orders.schedule_id` → `delivery_schedules.schedule_id` (setiap pesanan terikat pada satu jadwal kirim).
- `order_items.order_id` → `orders.order_id` (satu pesanan dapat berisi satu atau lebih item produk).
- `order_items.product_id` → `products.product_id` (mengacu pada katalog SKU, dengan harga terkunci di `unit_price_at_order`).
- `stock_movements.ingredient_id` → `ingredients.ingredient_id` (log mutasi stok per bahan baku).
- `stock_movements.schedule_id` → `delivery_schedules.schedule_id` (mengaitkan pemakaian/waste bahan dengan batch jadwal kirim).

---

## 1. Tabel Operasional Bersih (`data/cleaned/`)

### 1.1 `products.csv` — Katalog Produk (16 baris, 9 kolom)
Menyimpan daftar SKU aktual Tewiwi Bakehouse beserta harga satuan dan penanda produk unggulan.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `product_id` | String (PK) | `PRD-001` s.d. `PRD-016` | Kode unik produk. |
| `product_name` | String | `Blueberry Cheese Crumble` | Nama resmi produk pada katalog. |
| `category` | String | `Brownies`, `Soft Sourdough`, `Loaf`, `Artisan Sourdough`, `Paket`, dll. | Kategori menu (7 kategori). |
| `unit` | String | `pcs`, `loaf`, `box`, `pack` | Satuan jual produk. |
| `unit_price` | Integer | `18000`, `23000`, `62000` | Harga satuan aktif saat ini (Rupiah). |
| `is_best_seller` | Boolean | `True` / `False` | Penanda 4 SKU *Best Seller* utama. |
| `lead_time_days` | Integer | `2` | Waktu persiapan produksi sebelum hari kirim (H-2). |
| `capacity_weight` | Float | `1.0` | Bobot konsumsi slot kapasitas per unit produk. |
| `is_active` | Boolean | `True` | Status ketersediaan produk di katalog. |

---

### 1.2 `delivery_schedules.csv` — Jadwal Pengiriman (78 baris, 6 kolom)
Menyimpan daftar jadwal kirim rutin setiap hari Selasa dan Jumat beserta batas kapasitas dan tenggat persiapan H-2.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `schedule_id` | String (PK) | `SCH-001` s.d. `SCH-078` | Kode unik jadwal pengiriman. |
| `delivery_date` | Date (`YYYY-MM-DD`) | `2026-04-03` s.d. `2026-12-29` | Tanggal pengiriman (72 historis + 6 mendatang). |
| `day_of_week` | String | `Selasa`, `Jumat` | Hari pengiriman. |
| `prep_deadline_date` | Date (`YYYY-MM-DD`) | `2026-04-01` | Tanggal tenggat persiapan produksi (H-2 dari `delivery_date`). |
| `max_capacity_pcs` | Integer | `65` (Selasa), `85` (Jumat) | Batas maksimal kapasitas produksi per jadwal. |
| `status` | String | `completed`, `open` | `completed` = jadwal selesai (72), `open` = jadwal aktif mendatang (6). |

---

### 1.3 `orders.csv` — Header Pesanan (1.393 baris, 12 kolom)
Menyimpan ringkasan transaksi pesanan pelanggan dari berbagai kanal.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `order_id` | String (PK) | `ORD-00001` s.d. `ORD-01393` | Kode unik pesanan. |
| `order_date` | Date (`YYYY-MM-DD`) | `2026-03-30` | Tanggal pesanan dicatat/masuk. |
| `schedule_id` | String (FK) | `SCH-001` | Referensi ke `delivery_schedules.schedule_id`. |
| `delivery_date` | Date (`YYYY-MM-DD`) | `2026-04-03` | Tanggal kirim sesuai jadwal terpilih. |
| `customer_code` | String | `CUST-0021` | Kode anonim pelanggan (Non-PII, 219 kode unik). |
| `source_channel` | String | `Tally`, `WhatsApp`, `Shopee` | Kanal asal pemesanan. |
| `shipping_method` | String | `Kurir Instant`, `Sameday Ahsan Express`, `Self-pickup`, `Paxel` | Metode pengiriman yang dipilih pelanggan. |
| `has_greeting_card` | Boolean | `True` / `False` | Penanda permintaan kartu ucapan. |
| `is_bulk_order` | Boolean | `True` / `False` | Penanda pesanan dalam jumlah besar. |
| `status` | String | `confirmed`, `pending`, `cancelled` | Status pesanan. Hanya `confirmed` yang dihitung dalam estimasi omzet. |
| `total_qty` | Integer | `1`, `2`, `3`, `4` | Total jumlah unit item dalam satu pesanan. |
| `total_order_value` | Integer | `72000`, `116000` | Total nilai pesanan dalam Rupiah (hasil jumlah seluruh `subtotal` item). |

---

### 1.4 `order_items.csv` — Detail Item Pesanan (2.310 baris, 6 kolom)
Menyimpan rincian produk yang dipesan pada setiap transaksi di `orders.csv`.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `order_item_id` | String (PK) | `ITM-00001` s.d. `ITM-02310` | Kode unik baris detail item. |
| `order_id` | String (FK) | `ORD-00001` | Referensi ke `orders.order_id`. |
| `product_id` | String (FK) | `PRD-003` | Referensi ke `products.product_id`. |
| `quantity` | Integer | `1` s.d. `9` | Jumlah unit produk yang dipesan (`> 0`). |
| `unit_price_at_order` | Integer | `23000`, `36000` | Snapshot harga satuan saat pesanan dibuat (tidak berubah meski harga katalog naik). |
| `subtotal` | Integer | `69000`, `72000` | Nilai baris item (`quantity × unit_price_at_order`). |

---

### 1.5 `ingredients.csv` — Master Bahan Baku (14 baris, 7 kolom)
Menyimpan daftar bahan baku utama produksi beserta ambang batas stok minimum.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `ingredient_id` | String (PK) | `ING-001` s.d. `ING-014` | Kode unik bahan baku. |
| `ingredient_name` | String | `Tepung Protein Tinggi`, `Cream Cheese` | Nama bahan baku atau kemasan. |
| `category` | String | `Dry`, `Perishable`, `Semi-Perishable`, `Packaging` | Kategori daya tahan / jenis bahan. |
| `unit` | String | `gram`, `pcs` | Satuan pengukuran stok. |
| `initial_stock` | Integer | `25000`, `4000` | Saldo stok awal bahan baku. |
| `min_stock_threshold` | Integer | `5000`, `1000` | Batas stok minimum untuk pemicu peringatan belanja (*restock*). |
| `is_perishable` | Boolean | `True` / `False` | Penanda bahan mudah rusak/basi. |

---

### 1.6 `stock_movements.csv` — Riwayat Mutasi Stok (1.317 baris, 8 kolom)
Menyimpan buku besar (*ledger*) seluruh pergerakan stok bahan baku agar saldo selalu terlacak dan terhindar dari pengurangan ganda.

| Nama Kolom | Tipe Data | Contoh / Nilai Valid | Keterangan |
| :--- | :--- | :--- | :--- |
| `movement_id` | String (PK) | `MOV-00001` s.d. `MOV-01317` | Kode unik catatan mutasi stok. |
| `ingredient_id` | String (FK) | `ING-001` | Referensi ke `ingredients.ingredient_id`. |
| `movement_date` | Date (`YYYY-MM-DD`) | `2026-04-01` | Tanggal terjadinya mutasi stok. |
| `schedule_id` | String (FK) | `SCH-001` | Referensi jadwal kirim terkait (jika relevan dengan produksi). |
| `movement_type` | String | `in`, `out`, `used`, `waste` | Jenis mutasi: `in` (masuk), `out` (keluar non-produksi), `used` (dipakai produksi), `waste` (terbuang/basi). |
| `quantity` | Integer | `3998`, `846` | Jumlah mutasi dalam satuan bahan (`gram` atau `pcs`). |
| `stock_after` | Integer | `21002`, `3154` | Saldo stok tersisa tepat setelah mutasi dicatat (`>= 0`). |
| `notes` | String | `Produksi batch kirim 2026-04-03` | Keterangan sumber atau alasan mutasi. |

---

## 2. Dataset Fitur Pemodelan & Artefak Model

### 2.1 `data/cleaned/demand_features.csv` (1.120 baris, 21 kolom)
Dataset panel per jadwal dan per SKU (70 jadwal historis × 16 SKU) yang disiapkan khusus untuk pelatihan dan evaluasi model prediksi permintaan. Seluruh fitur riwayat dihitung menggunakan `.shift(1)` agar bebas *data leakage*.

| Kelompok | Nama Kolom | Tipe Data | Keterangan |
| :--- | :--- | :--- | :--- |
| **Identitas** | `schedule_id`, `delivery_date`, `product_id`, `product_name`, `category`, `unit_price`, `day_of_week`, `day_of_month` | String / Date / Int | Kolom referensi jadwal dan produk (`product_id` & `category` dipakai sebagai fitur kategorikal). |
| **Produk & Kapasitas** | `is_best_seller`, `max_capacity_pcs` | Integer | Indikator *Best Seller* (`0`/`1`) dan batas kapasitas jadwal (`65`/`85`). |
| **Kalender & Tren** | `is_friday`, `month`, `is_payday_week`, `schedule_index` | Integer | Penanda hari Jumat (`0`/`1`), bulan (`4`–`12`), minggu gajian tgl 25–5 (`0`/`1`), dan urutan kronologis jadwal. |
| **Riwayat (*Lag* & *Rolling*)** | `lag_1_qty`, `lag_2_qty`, `lag_4_qty`, `rolling_mean_4`, `rolling_std_4`, `same_day_lag_mean_2` | Int / Float | Permintaan 1, 2, dan 4 jadwal sebelumnya; rata-rata & simpangan baku 4 jadwal terakhir; serta rata-rata 2 jadwal terakhir pada hari kirim yang sama (Selasa–Selasa / Jumat–Jumat). |
| **Target** | `target_qty` | Integer | Jumlah unit aktual pesanan `confirmed` per SKU pada jadwal tersebut (variabel yang diprediksi). |

### 2.2 `models/latest_history_snapshot.csv` (1.152 baris, 10 kolom)
Cuplikan riwayat permintaan aktual seluruh 72 jadwal `completed` × 16 SKU (`schedule_id`, `delivery_date`, `schedule_index`, `product_id`, `product_name`, `category`, `unit_price`, `is_best_seller`, `is_friday`, `target_qty`) yang dipakai oleh fungsi inferensi untuk membentuk fitur *lag* saat memprediksi jadwal baru.

---

## 3. Tabel Patokan Rekonsiliasi (`outputs/`)

### 3.1 `reconciliation_monthly_revenue.csv` (9 baris, 4 kolom)
Angka patokan (*Golden Numbers*) bulanan khusus pesanan `confirmed` untuk memverifikasi ketepatan perhitungan omzet pada aplikasi web.
- `bulan` (String, `YYYY-MM`): Periode bulan pengiriman (`2026-04` s.d. `2026-12`).
- `jumlah_pesanan` (Integer): Total pesanan `confirmed` per bulan.
- `total_unit` (Integer): Total unit produk terjual per bulan.
- `estimasi_omzet` (Integer): Total estimasi omzet terkonfirmasi dalam Rupiah.

### 3.2 `reconciliation_open_schedules.csv` (6 baris, 9 kolom)
Angka patokan sisa slot kapasitas untuk 6 jadwal pengiriman mendatang yang masih berstatus `open`.
- `schedule_id`, `delivery_date`, `day_of_week`, `prep_deadline_date`, `max_capacity_pcs`: Identitas dan batas kapasitas jadwal aktif.
- `pesanan_confirmed` (Integer): Jumlah pesanan terkonfirmasi yang sudah masuk.
- `unit_terisi` (Integer): Total unit kapasitas yang sudah terpakai.
- `omzet_terkonfirmasi` (Integer): Estimasi omzet sementara pada jadwal tersebut (Rupiah).
- `sisa_kapasitas` (Integer): Sisa slot produksi yang masih tersedia (`max_capacity_pcs - unit_terisi`).