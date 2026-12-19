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
