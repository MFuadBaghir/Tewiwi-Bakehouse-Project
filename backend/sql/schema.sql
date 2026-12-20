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

-- Isi paket: produk paket (misalnya Paket Alit) terdiri dari beberapa produk lain.
-- quantity = jumlah unit produk isi untuk SATU paket (boleh pecahan, misalnya 0,25 untuk versi mini).
-- Resep paket disusun otomatis dari resep produk isinya (lihat src/lib/packages.js), jadi biaya bahan,
-- kebutuhan bahan di rekap produksi, dan pemakaian stok paket selalu mengikuti produk isinya.
CREATE TABLE IF NOT EXISTS product_components (
  package_id   INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  component_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  quantity     NUMERIC(12, 4) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (package_id, component_id),
  CHECK (package_id <> component_id)
);
CREATE INDEX IF NOT EXISTS product_components_component_idx ON product_components (component_id);

-- ---------- Harga bahan per tanggal ----------
-- Harga bahan berubah dari hari ke hari, jadi disimpan sebagai riwayat per tanggal, bukan satu angka.
-- Sumber harga ada dua:
--   1. Belanja (restock) yang mencantumkan total harga: harga per satuan = total harga / jumlah, pada tanggal belanja.
--   2. Catatan harga manual (misalnya cek harga pasar hari ini), maksimal satu per bahan per tanggal.
CREATE TABLE IF NOT EXISTS ingredient_prices (
  id            SERIAL PRIMARY KEY,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients (id) ON DELETE CASCADE,
  effective_on  DATE NOT NULL,
  unit_price    NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
  note          TEXT,
  created_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ingredient_id, effective_on)
);

-- Gabungan kedua sumber. Urutan "terbaru": tanggal, lalu waktu dicatat, lalu sumber, lalu ID.
CREATE OR REPLACE VIEW ingredient_price_log AS
SELECT m.ingredient_id, m.occurred_on AS effective_on, m.created_at, 'belanja'::text AS source, m.id AS ref_id,
       ROUND(m.total_cost::numeric / m.quantity, 2) AS unit_price
FROM stock_movements m
WHERE m.movement_type = 'masuk' AND m.total_cost IS NOT NULL
UNION ALL
SELECT p.ingredient_id, p.effective_on, p.created_at, 'manual'::text, p.id, p.unit_price
FROM ingredient_prices p;

-- Harga per satuan bahan pada suatu tanggal = harga terakhir yang tercatat sampai tanggal itu.
-- Bila belum ada harga sampai tanggal itu, dipakai harga paling awal yang tercatat (agar pesanan lama tidak kosong biayanya).
-- Tanggal 'infinity' berarti harga terkini. NULL bila bahan belum pernah punya harga sama sekali.
CREATE OR REPLACE FUNCTION ingredient_price_on(p_ingredient integer, p_date date)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT l.unit_price FROM ingredient_price_log l
      WHERE l.ingredient_id = p_ingredient AND l.effective_on <= p_date
      ORDER BY l.effective_on DESC, l.created_at DESC, l.source DESC, l.ref_id DESC LIMIT 1),
    (SELECT l.unit_price FROM ingredient_price_log l
      WHERE l.ingredient_id = p_ingredient
      ORDER BY l.effective_on ASC, l.created_at ASC, l.source ASC, l.ref_id ASC LIMIT 1))
$$;

-- Biaya bahan (HPP bahan) per unit produk pada suatu tanggal = jumlah dari (jumlah resep x harga bahan pada tanggal itu),
-- dibulatkan ke rupiah per baris resep, sehingga baris-baris resep selalu menjumlah tepat ke angka HPP.
-- Satu-satunya sumber angka HPP, dipakai oleh daftar produk, omzet, rekap produksi, dan dasbor.
-- recipe_count = 0 berarti resep belum diisi; unpriced_count > 0 berarti ada bahan yang belum pernah punya harga.
CREATE OR REPLACE FUNCTION product_cost_on(p_product integer, p_date date)
RETURNS TABLE (recipe_count integer, unpriced_count integer, unit_cost numeric) LANGUAGE sql STABLE AS $$
  SELECT COUNT(*)::int,
         (COUNT(*) FILTER (WHERE x.price IS NULL))::int,
         COALESCE(SUM(ROUND(x.quantity * x.price)), 0)
  FROM (SELECT pi.quantity, ingredient_price_on(pi.ingredient_id, p_date) AS price
        FROM product_ingredients pi WHERE pi.product_id = p_product) x
$$;

-- Biaya bahan per produk dengan harga bahan terkini (untuk daftar produk dan editor resep).
CREATE OR REPLACE VIEW product_costs AS
SELECT p.id AS product_id, c.recipe_count, c.unpriced_count, c.unit_cost
FROM products p CROSS JOIN LATERAL product_cost_on(p.id, 'infinity'::date) c;

-- Pindahan dari versi lama yang menyimpan satu harga per bahan (kolom ingredients.unit_cost):
-- harga yang belum ada di riwayat dipindahkan sebagai catatan harga manual bertanggal hari ini, lalu kolom lama dihapus.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'ingredients' AND column_name = 'unit_cost') THEN
    EXECUTE $q$
      INSERT INTO ingredient_prices (ingredient_id, effective_on, unit_price, note)
      SELECT i.id, CURRENT_DATE, i.unit_cost, 'Dipindahkan dari harga lama'
      FROM ingredients i
      WHERE i.unit_cost IS NOT NULL
        AND ingredient_price_on(i.id, 'infinity'::date) IS DISTINCT FROM i.unit_cost
      ON CONFLICT (ingredient_id, effective_on) DO NOTHING
    $q$;
    EXECUTE 'ALTER TABLE ingredients DROP COLUMN unit_cost';
  END IF;
END $$;
