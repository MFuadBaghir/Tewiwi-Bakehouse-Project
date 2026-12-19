-- Skema database Tewiwi Smart Order, Production & Revenue Monitoring
-- Aman dijalankan berulang (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  category        TEXT NOT NULL DEFAULT 'Lainnya',
  price           INTEGER NOT NULL CHECK (price >= 0),
  -- jumlah unit kapasitas yang dipakai satu item produk pada jadwal kirim
  capacity_units  INTEGER NOT NULL DEFAULT 1 CHECK (capacity_units > 0),
  shelf_life_note TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS delivery_schedules (
  id            SERIAL PRIMARY KEY,
  delivery_date DATE NOT NULL UNIQUE,
  label         TEXT,
  capacity      INTEGER NOT NULL CHECK (capacity > 0),
  note          TEXT,
  is_open       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id             SERIAL PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,
  customer_label TEXT NOT NULL,
  channel        TEXT NOT NULL CHECK (channel IN ('tally', 'whatsapp', 'lainnya')),
  schedule_id    INTEGER NOT NULL REFERENCES delivery_schedules (id) ON DELETE RESTRICT,
  status         TEXT NOT NULL DEFAULT 'menunggu'
                 CHECK (status IN ('menunggu', 'terkonfirmasi', 'diproduksi', 'dikirim', 'selesai', 'dibatalkan')),
  notes          TEXT,
  created_by     INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS orders_schedule_idx ON orders (schedule_id);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);

-- Harga dan unit kapasitas disalin ke baris pesanan saat pesanan dibuat,
-- sehingga perubahan harga katalog tidak mengubah pesanan lama.
CREATE TABLE IF NOT EXISTS order_items (
  id             SERIAL PRIMARY KEY,
  order_id       INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id     INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_name   TEXT NOT NULL,
  unit_price     INTEGER NOT NULL CHECK (unit_price >= 0),
  capacity_units INTEGER NOT NULL CHECK (capacity_units > 0),
  quantity       INTEGER NOT NULL CHECK (quantity > 0)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS ingredients (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  unit       TEXT NOT NULL,
  min_stock  NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  note       TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sisa stok selalu dihitung dari riwayat ini (awal + masuk - keluar - digunakan - terbuang),
-- jadi satu pengurangan tidak pernah terhitung dua kali.
CREATE TABLE IF NOT EXISTS stock_movements (
  id            SERIAL PRIMARY KEY,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('awal', 'masuk', 'keluar', 'digunakan', 'terbuang')),
  quantity      NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
  occurred_on   DATE NOT NULL DEFAULT CURRENT_DATE,
  note          TEXT,
  created_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_movements_ingredient_idx ON stock_movements (ingredient_id, occurred_on DESC);

-- Manajemen karyawan dan penggajian (hanya diakses akun owner).
-- Sengaja tidak menyimpan data pribadi seperti nomor rekening, telepon, atau alamat.
CREATE TABLE IF NOT EXISTS employees (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  position   TEXT NOT NULL DEFAULT 'Staf',
  -- bulanan: pay_rate adalah gaji per bulan. harian: pay_rate adalah upah per hari kerja.
  pay_type   TEXT NOT NULL CHECK (pay_type IN ('bulanan', 'harian')),
  pay_rate   INTEGER NOT NULL CHECK (pay_rate >= 0),
  joined_on  DATE NOT NULL DEFAULT CURRENT_DATE,
  ended_on   DATE,
  note       TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ended_on IS NULL OR ended_on >= joined_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS employees_name_uniq ON employees (lower(name));

-- Satu baris slip gaji per karyawan per bulan. Nama, jabatan, dan tarif disalin saat slip dibuat,
-- jadi mengubah data karyawan tidak mengubah slip lama. Total dihitung dari kolom-kolom ini, bukan disimpan.
CREATE TABLE IF NOT EXISTS payroll_entries (
  id            SERIAL PRIMARY KEY,
  employee_id   INTEGER NOT NULL REFERENCES employees (id) ON DELETE RESTRICT,
  period        TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  employee_name TEXT NOT NULL,
  position      TEXT NOT NULL,
  pay_type      TEXT NOT NULL CHECK (pay_type IN ('bulanan', 'harian')),
  pay_rate      INTEGER NOT NULL CHECK (pay_rate >= 0),
  days_worked   INTEGER NOT NULL DEFAULT 0 CHECK (days_worked BETWEEN 0 AND 31),
  allowance     INTEGER NOT NULL DEFAULT 0 CHECK (allowance >= 0),
  bonus         INTEGER NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  deduction     INTEGER NOT NULL DEFAULT 0 CHECK (deduction >= 0),
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'dibayar')),
  paid_on       DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, period),
  CHECK ((status = 'dibayar') = (paid_on IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS payroll_entries_period_idx ON payroll_entries (period);

-- Harga bahan, pembelian, dan resep produk (menghubungkan stok, pesanan, omzet, dan laba).
-- unit_cost: harga per satuan bahan (rupiah) yang dipakai untuk menghitung biaya bahan.
-- Diisi manual atau otomatis dari pembelian terbaru yang mencantumkan total harga.
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(14, 2) CHECK (unit_cost IS NULL OR unit_cost >= 0);
-- total_cost: total uang yang dibayar untuk satu pembelian (hanya untuk catatan "masuk").
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS total_cost INTEGER CHECK (total_cost IS NULL OR total_cost > 0);
-- schedule_id: pemakaian bahan yang dicatat dari rekap produksi satu jadwal kirim (hanya untuk "digunakan").
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS schedule_id INTEGER REFERENCES delivery_schedules (id) ON DELETE SET NULL;
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_cost_only_purchase;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_cost_only_purchase CHECK (total_cost IS NULL OR movement_type = 'masuk');
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_schedule_only_usage;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_schedule_only_usage CHECK (schedule_id IS NULL OR movement_type = 'digunakan');
CREATE INDEX IF NOT EXISTS stock_movements_schedule_idx ON stock_movements (schedule_id) WHERE schedule_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stock_movements_purchase_idx ON stock_movements (occurred_on) WHERE movement_type = 'masuk';

-- Resep: jumlah bahan untuk SATU unit produk, dalam satuan bahan tersebut.
CREATE TABLE IF NOT EXISTS product_ingredients (
  product_id    INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  quantity      NUMERIC(12, 4) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (product_id, ingredient_id)
);
CREATE INDEX IF NOT EXISTS product_ingredients_ingredient_idx ON product_ingredients (ingredient_id);

-- Biaya bahan (HPP bahan) per unit produk = jumlah dari (jumlah resep x harga bahan) tiap bahan, dibulatkan ke rupiah per baris,
-- sehingga baris-baris resep selalu menjumlah tepat ke angka HPP.
-- Satu-satunya sumber angka HPP, dipakai oleh daftar produk, omzet, rekap produksi, dan dasbor.
-- recipe_count = 0 berarti resep belum diisi; unpriced_count > 0 berarti ada bahan yang belum punya harga.
CREATE OR REPLACE VIEW product_costs AS
SELECT p.id AS product_id,
       COUNT(pi.ingredient_id)::int AS recipe_count,
       COUNT(pi.ingredient_id) FILTER (WHERE i.unit_cost IS NULL)::int AS unpriced_count,
       COALESCE(SUM(ROUND(pi.quantity * i.unit_cost)), 0) AS unit_cost
FROM products p
LEFT JOIN product_ingredients pi ON pi.product_id = p.id
LEFT JOIN ingredients i ON i.id = pi.ingredient_id
GROUP BY p.id;
