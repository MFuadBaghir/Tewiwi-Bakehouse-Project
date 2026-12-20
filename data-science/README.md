# Tewiwi Bakehouse — Smart Order, Production & Revenue Monitoring (Data Science)

**Capstone Project Asah 2026 | Tim A26-CS310**  
- **UMKM:** Tewiwi Bakehouse (Bandung — *Artisan Sourdough & Espresso Brownies*)  
- **Use Case:** Smart Order, Production & Revenue Monitoring  
- **Dasbor Interaktif (Live):** [Buka Dasbor Streamlit](https://tewiwi-bakehouse-ds.streamlit.app/)

---

## 1. Latar Belakang Masalah UMKM & Peran Data dalam Solusi

Tewiwi Bakehouse menerima pesanan melalui Tally, WhatsApp, dan Shopee, namun operasional pasca-pesanan masih dikelola secara manual:
1. Pesanan masuk belum terhubung langsung dengan batas kapasitas produksi dan jadwal pengiriman rutin (**Selasa & Jumat**), padahal produksi memerlukan persiapan minimal **H-2**.
2. Pengecekan stok bahan baku masih manual sehingga pesanan dalam jumlah besar (*bulk order*) maupun pembatalan mendadak berisiko memicu bahan mudah rusak (*perishable*) terbuang (*waste*).
3. Pemilik usaha membutuhkan ringkasan nilai pesanan (*estimasi omzet*) per periode secara cepat tanpa membuat pembukuan terpisah.

**Peran Data Science dalam Solusi Tim:**
- Menyiapkan dataset operasional yang bersih, terstandarisasi, terdokumentasi (*data dictionary*), dan 100% bebas data pribadi pelanggan (Non-PII).
- Menganalisis pola permintaan, performa produk, kanal pemesanan, dan pemicu *waste* bahan baku sebagai dasar pengambilan keputusan operasional dan fitur aplikasi web.
- Menyediakan angka patokan rekonsiliasi (*Golden Numbers*) untuk memverifikasi ketepatan perhitungan KPI pada dasbor.
- Membangun model prediksi permintaan per produk (*demand forecasting*) serta dasbor analitik interaktif (Streamlit) untuk membantu perencanaan produksi sebelum tenggat H-2.

---

## 2. Pertanyaan Bisnis yang Dijawab

1. **Pola Permintaan & Kapasitas Jadwal:** Bagaimana perbandingan volume permintaan dan utilisasi kapasitas pada hari kirim **Selasa vs Jumat**, serta bagaimana pengaruh minggu gajian (*payday week*, tanggal 25–5)?
2. **Performa Produk & Kontribusi *Best Seller*:** Produk dan kategori mana yang menyumbang volume serta estimasi omzet terbesar, dan seberapa dominan kontribusi 4 SKU *Best Seller*?
3. **Kanal Pemesanan, Pengiriman & *Bulk Order*:** Kanal pemesanan dan metode kirim apa yang paling dominan, berapa jarak waktu pesan rata-rata sebelum H-2, serta bagaimana profil pesanan besar (*bulk order*) dan pembatalan?
4. **Penggunaan Bahan Baku & Pemicu *Waste*:** Bahan baku apa yang memiliki rasio *waste* tertinggi, dan apakah pembatalan *bulk order* berdampak pada lonjakan *waste* bahan *perishable*?
5. **Tren Estimasi Omzet & Ketepatan Data:** Bagaimana tren estimasi omzet bulanan (khusus pesanan `confirmed`) dan apakah perhitungan pada dasbor cocok 100% dengan angka patokan notebook?

---

## 3. Alur Pipeline Data & Tahapan Pengolahan

1. **Data Generation (`generate_tewiwi_raw.py`)**  
   Membentuk dataset mentah sintetis (`seed=2026`, 100% Non-PII) berbasis katalog aktual Tewiwi Bakehouse (16 SKU, harga riil, 4 *Best Seller*, dan aturan kirim Selasa/Jumat) dengan injeksi anomali realistis.
2. **Data Wrangling & Cleaning (`notebooks/01_data-wrangling-cleaning.ipynb`)**  
   - *Assessing:* Mengaudit 6 tabel mentah dan mendeteksi duplikat (28 baris `orders`, 35 `order_items`, 13 `stock_movements`), 70 tanggal non-ISO (`DD/MM/YYYY`), 27 *missing values* `shipping_method`, 3 `quantity` negatif, 2 `subtotal` kosong, serta inkonsistensi kapitalisasi dan penamaan SKU (`"  Abon Sosis  "`).
   - *Cleaning & Validation:* Membersihkan seluruh anomali, menyeragamkan format, menghitung ulang subtotal dan total pesanan, serta memvalidasi 6 aturan integritas bisnis (`0 null`, `0 duplikat`, 100% patuh batas H-2, kapasitas, dan saldo stok `>= 0`).
   - *Export:* Menghasilkan 6 CSV bersih di `data/cleaned/` dan skrip referensi `data/seed_postgresql.sql`.
3. **Business EDA & Reconciliation (`notebooks/02_eda-business-analysis.ipynb`)**  
   Menjawab 5 pertanyaan bisnis, menghasilkan 5 grafik visualisasi di `outputs/figures/`, serta mengekspor angka patokan rekonsiliasi (`outputs/reconciliation_*.csv`).
4. **Feature Engineering & Demand Forecasting (`notebooks/03_demand-forecasting-modeling.ipynb`)**  
   Menyusun `data/cleaned/demand_features.csv` bebas *data leakage* (`.shift(1)`), mengevaluasi model dengan *time-based split* 80/20, melakukan *hyperparameter tuning* (`TimeSeriesSplit`), dan mengekspor pipeline model final ke folder `models/`.
5. **Interactive Business & Forecast Dashboard (`app.py`)**  
   Menyajikan seluruh indikator bisnis, filter interaktif, pembaruan data via unggah CSV, panel verifikasi ketepatan data, dan simulasi prediksi permintaan berbasis Streamlit.

---

## 4. Ringkasan Dataset, Sumber & Keterbatasan

Kamus data lengkap (definisi kolom, tipe data, contoh nilai, dan relasi antar tabel) tersedia di **[`data/data_dictionary.md`](data/data_dictionary.md)**.

- **Sumber Data:** Katalog 16 produk, harga satuan, metode kirim, dan jadwal kirim (Selasa & Jumat) mengacu pada pricelist dan form Tally aktual Tewiwi Bakehouse. Riwayat transaksi pesanan dan mutasi stok merupakan **data sintetis** (`seed=2026`, dibangkitkan melalui `generate_tewiwi_raw.py`) karena data historis aktual UMKM tidak tersedia.
- **Skala Dataset Bersih:** 16 produk (4 *Best Seller*), 14 bahan baku, 78 jadwal kirim (72 jadwal historis `completed` periode `2026-04-03` s.d. `2026-12-08` + 6 jadwal mendatang `open`), 1.393 pesanan, 2.310 detail item, dan 1.317 mutasi stok.
- **Privasi Data:** 100% Non-PII — tidak memuat nama, nomor HP, alamat, atau rekening pelanggan (hanya kode anonim `CUST-xxxx`).
- **Keterbatasan:** Seluruh temuan analitik dan akurasi model dihitung pada data simulasi sintetis sehingga tidak membuktikan performa operasional aktual Tewiwi Bakehouse sebelum divalidasi/dilatih ulang menggunakan data transaksi riil minimal 2–3 bulan.

---

## 5. Temuan Bisnis Utama (EDA) & Rekomendasi Operasional

### Temuan Utama (Berdasarkan 72 Jadwal Historis `completed`)
- **Skala Operasional Historis:** Tercatat 1.272 pesanan terkonfirmasi (95,4%), 51 dibatalkan (3,8%), total 3.221 unit terjual, estimasi omzet Rp110.031.000, rata-rata nilai pesanan (AOV) Rp86.502, dan rata-rata jarak pemesanan 4,01 hari sebelum hari kirim.
- **Lonjakan Hari Jumat & Minggu Gajian:** Permintaan hari Jumat rata-rata **51,14 unit/jadwal** (**+33,4% lebih tinggi** dibandingkan Selasa sebesar 38,33 unit/jadwal), dan kembali meningkat saat minggu gajian tanggal 25–5 (Jumat 57,86 unit; Selasa 43,62 unit).
- **Dominasi 4 SKU *Best Seller*:** Hanya 4 dari 16 SKU (`Blueberry Cheese Crumble`, `Espresso Fudgy Brownies L (10x20)`, `Cranberry Walnut Creamcheese`, dan `Paket Alit`) menyumbang **42,13% volume unit** dan **51,16% total estimasi omzet**.
- **Kanal & Pengiriman:** Pesanan didominasi **Tally (68,79%)** diikuti **WhatsApp (24,21%)** dan **Shopee (7,00%)**, dengan pengiriman terbanyak melalui *Sameday Ahsan Express* (34,43%) dan *Kurir Instant* (30,27%).
- **Risiko *Waste* Bahan *Perishable*:** 5 bahan paling rentan terbuang seluruhnya merupakan bahan *perishable*, yaitu *Cream Cheese* (3,88%), *Selai Blueberry* (3,25%), *Sosis & Abon Sapi* (3,11%), *Unsalted Butter* (2,89%), dan *Sourdough Starter* (1,81%). Jadwal yang mengalami pembatalan *bulk order* mencatat rata-rata *waste* bahan *perishable* **539,80 gram/jadwal**, melonjak **~6,8×** dibanding jadwal normal (79,12 gram/jadwal).

### Rekomendasi Operasional untuk Tewiwi Bakehouse
1. **Diferensiasi Kapasitas Slot Selasa vs Jumat:** Tetapkan batas kapasitas default yang lebih tinggi pada hari Jumat (misal 85 pcs) dibanding Selasa (65 pcs), terutama saat minggu gajian (tanggal 25–5), dengan tampilan jadwal alternatif otomatis saat slot penuh.
2. **Aturan Konfirmasi & *Cutoff* H-2 untuk *Bulk Order*:** Terapkan konfirmasi final/DP sebelum batas H-2 pada pesanan besar (≥ 10 pcs) agar bahan *perishable* tidak terlanjur disiapkan sebelum pesanan berstatus `confirmed`.
3. **Prioritas Rekap Produksi 4 *Best Seller*:** Soroti 4 SKU *Best Seller* pada daftar persiapan H-2 untuk mempercepat perencanaan adonan dan bahan utama.
4. **Pemantauan Ambang Stok & Riwayat *Waste* Bahan *Perishable*:** Pantau berkala rasio *waste* pada 5 bahan *perishable* teratas agar pembelian bahan segar lebih terukur.

---

## 6. Pemodelan Prediksi Permintaan (*Demand Forecasting*)

Model memprediksi **jumlah unit permintaan per SKU (`target_qty`)** untuk jadwal pengiriman berikutnya.

- **Dataset & Fitur:** `data/cleaned/demand_features.csv` (**1.120 baris** = 70 jadwal historis × 16 SKU) dengan 14 fitur:
  - *Kategorikal (2):* `product_id`, `category` (`OneHotEncoder`).
  - *Numerikal (12):* `is_best_seller`, `max_capacity_pcs`, `is_friday`, `month`, `is_payday_week`, `schedule_index`, serta 6 fitur riwayat bebas *data leakage* (`.shift(1)`): `lag_1_qty`, `lag_2_qty`, `lag_4_qty`, `rolling_mean_4`, `rolling_std_4`, `same_day_lag_mean_2` (`StandardScaler`).
- **Pembagian Data:** *Time-based split* 80/20 secara kronologis tanpa pengacakan (*no shuffle*) untuk mencegah kebocoran data masa depan — **Train:** 56 jadwal (`2026-04-10` s.d. `2026-10-20`, 896 baris); **Test:** 14 jadwal (`2026-10-23` s.d. `2026-12-08`, 224 baris).

### Tabel Perbandingan Model (Pada Testing Set — 14 Jadwal Terakhir)

| Model | Set Fitur | Test MAE (unit) | Test RMSE (unit) | Test $R^2$ |
| :--- | :--- | :---: | :---: | :---: |
| **Ridge Regression (Tuned, `alpha=5.0`)** *(Terpilih)* | Fitur Lengkap + Tuning | **0,5219** | **0,6613** | **0,7804** |
| Ridge Regression | Fitur Lengkap (FE) | 0,5219 | 0,6613 | 0,7804 |
| Ridge Regression (Tanpa Lag/Tren) | Fitur Dasar Kalender | 0,5217 | 0,6643 | 0,7784 |
| Gradient Boosting (Tuned) | Fitur Lengkap + Tuning | 0,5323 | 0,6767 | 0,7700 |
| Gradient Boosting | Fitur Lengkap (FE) | 0,5475 | 0,6837 | 0,7652 |
| Random Forest | Fitur Lengkap (FE) | 0,5723 | 0,7288 | 0,7332 |
| Baseline (`rolling_mean_4`) | Historical Average | 0,7355 | 0,9160 | 0,5786 |

- **Alasan Pemilihan Model:** **Ridge Regression (Tuned, `alpha=5.0`)** dipilih karena mencatat **RMSE terendah (`0,6613`)** dan **$R^2$ tertinggi (`0,7804`)**, serta menurunkan **Test MAE sebesar 29,04%** dibanding *baseline* `rolling_mean_4` (`0,7355` → `0,5219` unit per SKU; dan pada level total agregat per jadwal turun dari `7,52` menjadi `1,98` unit). Penambahan *feature engineering* (tren & *lag/rolling*) memperbaiki RMSE dan $R^2$ dibanding fitur dasar kalender.
- **Batasan Model:** (1) Dilatih pada data sintetis sehingga wajib dilatih ulang pada data asli UMKM sebelum pemakaian nyata; (2) Memprediksi jumlah unit per SKU, bukan gramasi bahan baku langsung (tanpa BOM); (3) Output selalu dilabeli **`perkiraan_model`**, bukan pesanan masuk aktual dan tidak mengubah kapasitas slot secara otomatis.

---

## 7. Dasbor Interaktif (Streamlit) & Verifikasi Ketepatan Data

- **Tautan Dasbor Live:** [GANTI_DENGAN_LINK_STREAMLIT_KAMU]
- **Fitur Utama (`app.py`):**
  1. **Ringkasan & Tren Permintaan:** KPI pesanan terkonfirmasi, total unit, estimasi omzet (*nilai pesanan*, bukan laba), AOV, grafik tren bulanan, dan perbandingan Selasa vs Jumat serta minggu gajian.
  2. **Performa Produk & Kanal:** Peringkat 16 SKU (penanda 4 *Best Seller*) dan distribusi kanal pemesanan.
  3. **Stok Bahan & Analisis *Waste*:** Saldo akhir stok, status ambang minimum, dan rasio *waste* bahan *perishable*.
  4. **Simulasi Prediksi Permintaan:** Menjalankan `models/demand_model.joblib` secara interaktif untuk tanggal kirim dan kapasitas slot terpilih dengan label **`perkiraan_model`**.
  5. **Filter & Pembaruan Data:** Filter rentang tanggal kirim, status jadwal (`completed`/`open`), hari kirim, kanal, kategori produk, serta fitur **Unggah File CSV** (`orders.csv`, `order_items.csv`, `stock_movements.csv`) dengan validasi skema kolom otomatis.

### Hasil Verifikasi Ketepatan Data (Notebook 02 vs Dasbor Streamlit)
Pengujian rekonsiliasi global dilakukan dengan mencocokkan perhitungan seluruh dataset bersih pada Notebook 02 (`outputs/reconciliation_*.csv`) terhadap panel *Verifikasi Ketepatan Data* di Tab 1 Dasbor Streamlit:

| Metrik Verifikasi (Global — Seluruh Data Cleaned) | Patokan Notebook 02 | Hasil Dasbor Streamlit | Status |
| :--- | :---: | :---: | :---: |
| Total Pesanan Terkonfirmasi (`confirmed`) | 1.329 | 1.329 | **Cocok (100%)** |
| Total Pesanan Dibatalkan (`cancelled` — dikeluarkan) | 51 | 51 | **Cocok (100%)** |
| Total Pesanan Menunggu (`pending` — dikeluarkan) | 13 | 13 | **Cocok (100%)** |
| Total Unit Terkonfirmasi (`pcs/box/pack`) | 3.359 | 3.359 | **Cocok (100%)** |
| Total Estimasi Omzet Terkonfirmasi (`Rp`) | Rp114.683.000 | Rp114.683.000 | **Cocok (100%)** |

*Catatan uji prediksi:* Simulasi inferensi pada Tab 4 Dasbor untuk tanggal **Selasa, 2026-12-15** (kapasitas 65 pcs) menghasilkan **42 pcs (64,6% utilisasi)** — cocok 100% dengan simulasi di `notebooks/03_demand-forecasting-modeling.ipynb` dan `data/sample_api_payload.json`.

---

## 8. Panduan Penggunaan Output DS oleh Anggota Tim Lain

Seluruh keluaran tim Data Science disiapkan dalam format siap pakai dan terdokumentasi:
- **`data/cleaned/*.csv` & `data/data_dictionary.md`:** 6 tabel operasional bersih + `demand_features.csv` beserta spesifikasi kolom dan relasi antar tabel. Dapat langsung diimpor ke aplikasi analisis, basis data, maupun diunggah ke fitur *Upload CSV* pada dasbor Streamlit.
- **`data/seed_postgresql.sql`:** Referensi DDL dan skrip *seeding* PostgreSQL untuk mereplikasi 6 tabel operasional bersih secara relasional.
- **`models/demand_model.joblib`, `models/latest_history_snapshot.csv`, & `models/model_metadata.json`:** Artefak model siap pakai untuk inferensi (`joblib.load(...)`), riwayat lag terbaru, serta metadata parameter dan metrik evaluasi.
- **`data/sample_api_payload.json`:** Contoh kontrak *request/response* JSON (`POST /api/v1/predict-demand`) apabila model akan dihubungkan ke layanan REST/Inference API.
- **`outputs/reconciliation_monthly_revenue.csv` & `outputs/reconciliation_open_schedules.csv`:** Tabel *Golden Numbers* untuk mencocokkan perhitungan estimasi omzet bulanan dan sisa kapasitas 6 jadwal `open`.

---

## 9. Struktur Repositori

```text
Tewiwi-bakehouse-DS/
├── .gitignore
├── README.md
├── requirements.txt
├── app.py                                    # Aplikasi Dasbor Interaktif & Simulasi Prediksi (Streamlit)
├── generate_tewiwi_raw.py                    # Generator data mentah sintetis (seed=2026, Non-PII)
├── data/
│   ├── data_dictionary.md                    # Kamus data lengkap (kolom, tipe, relasi & aturan bisnis)
│   ├── raw/                                  # 6 tabel data mentah sebelum cleaning
│   ├── cleaned/                              # 6 tabel operasional bersih + demand_features.csv
│   ├── seed_postgresql.sql                   # Referensi skrip seeding relasional PostgreSQL
│   └── sample_api_payload.json               # Contoh kontrak request/response prediksi permintaan
├── notebooks/
│   ├── 01_data-wrangling-cleaning.ipynb      # Pembersihan, validasi aturan bisnis & ekspor data
│   ├── 02_eda-business-analysis.ipynb        # Analisis 5 pertanyaan bisnis, visualisasi & Golden Numbers
│   └── 03_demand-forecasting-modeling.ipynb  # Feature engineering, perbandingan model, tuning & ekspor
├── models/
│   ├── demand_model.joblib                   # Pipeline model final (Ridge Regression Tuned)
│   ├── latest_history_snapshot.csv           # Snapshot riwayat terbaru untuk fitur lag/rolling
│   └── model_metadata.json                   # Ringkasan parameter, metrik & tabel evaluasi model
└── outputs/
    ├── figures/                              # 7 grafik visualisasi EDA & evaluasi model (PNG)
    ├── reconciliation_monthly_revenue.csv    # Patokan estimasi omzet bulanan (Golden Numbers)
    └── reconciliation_open_schedules.csv     # Patokan sisa kapasitas 6 jadwal aktif (open)
```
---


## 10. Teknologi yang Digunakan

- **Bahasa & Lingkungan:** Python 3.11+, Jupyter Notebook, VS Code
- **Pengolahan Data & Visualisasi:** Pandas, NumPy, Matplotlib, Seaborn
- **Machine Learning:** Scikit-Learn, Joblib
- **Dasbor Interaktif:** Streamlit

---

## 11. Cara Menjalankan Proyek Secara Lokal

1. **Siapkan Virtual Environment dan Instal Dependensi** (PowerShell di folder root proyek):
   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install --upgrade pip
   python -m pip install -r requirements.txt
   ```

2. **(Opsional) Jalankan Ulang Pipeline Data & Notebook Secara Berurutan:**
   - `python generate_tewiwi_raw.py`
   - `notebooks/01_data-wrangling-cleaning.ipynb`
   - `notebooks/02_eda-business-analysis.ipynb`
   - `notebooks/03_demand-forecasting-modeling.ipynb`

3. **Jalankan Dasbor Interaktif Streamlit Secara Lokal:**
   ```powershell
   python -m streamlit run app.py
   ```
