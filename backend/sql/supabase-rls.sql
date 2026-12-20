-- Khusus Supabase. Jalankan sekali di SQL Editor setelah tabel dibuat (setelah npm run seed atau npm run migrate).
--
-- Supabase membuka tabel di skema "public" lewat Data API (PostgREST). Tabel yang dibuat lewat SQL tidak otomatis
-- dilindungi Row Level Security (RLS). Aplikasi ini tidak memakai Data API (backend Express terhubung langsung
-- sebagai pemilik tabel, yang tidak terpengaruh RLS), jadi cukup mengaktifkan RLS tanpa kebijakan apa pun.
-- Hasilnya, peran anon dan authenticated tidak bisa membaca atau mengubah satu baris pun, termasuk tabel users
-- (berisi hash kata sandi) dan data gaji.
--
-- Aman dijalankan berulang. Jalankan lagi bila nanti ada tabel baru.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END
$$;

-- Pemeriksaan: semua baris harus bernilai true.
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
