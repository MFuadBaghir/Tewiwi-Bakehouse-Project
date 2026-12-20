-- Mengisi isi Paket Alit (contoh) pada database yang SUDAH berisi data, tanpa menghapus apa pun.
-- Jalankan setelah tabel product_components dibuat (npm run migrate, atau tempel schema.sql di SQL Editor Supabase).
--
-- ASUMSI DEMO, bukan resep Tewiwi: menu menyebut "11 varian roti kecil + espresso brownies". Roti mini belum jadi
-- produk sendiri di katalog, jadi didekati dengan 0,4 roti ukuran biasa untuk tiap 6 varian roti di katalog
-- (sekitar 11 roti mini) ditambah 1 espresso brownies S. Ubah angkanya lewat tombol "Isi paket" di halaman Produk
-- bila isi sebenarnya berbeda. Aman dijalankan berulang: isi paket ditimpa dengan angka di bawah, lalu resepnya disusun ulang.

-- 1. Isi paket.
INSERT INTO product_components (package_id, component_id, quantity)
SELECT pa.id, c.id, v.qty
FROM products pa
CROSS JOIN (VALUES
  ('Espresso Fudgy Brownies (S, 10x5)', 1::numeric),
  ('Korean Garlic Creamcheese', 0.4),
  ('Blueberry Cheese Crumble', 0.4),
  ('Cranberry Walnut Creamcheese', 0.4),
  ('Dusty Choco Hazelnut', 0.4),
  ('Salt Bread Original', 0.4),
  ('Sei Cheese Salt Bread (Sei Sapi + Cheese)', 0.4)
) AS v(name, qty)
JOIN products c ON c.name = v.name
WHERE pa.name = 'Paket Alit (Semua Varian)'
ON CONFLICT (package_id, component_id) DO UPDATE SET quantity = EXCLUDED.quantity;

-- 2. Resep paket disusun dari resep produk isinya (sama dengan yang dilakukan aplikasi saat Isi paket disimpan).
DELETE FROM product_ingredients
WHERE product_id = (SELECT id FROM products WHERE name = 'Paket Alit (Semua Varian)');

INSERT INTO product_ingredients (product_id, ingredient_id, quantity)
SELECT pc.package_id, pi.ingredient_id, GREATEST(ROUND(SUM(pc.quantity * pi.quantity), 4), 0.0001)
FROM product_components pc
JOIN product_ingredients pi ON pi.product_id = pc.component_id
WHERE pc.package_id = (SELECT id FROM products WHERE name = 'Paket Alit (Semua Varian)')
GROUP BY pc.package_id, pi.ingredient_id;

-- Pemeriksaan: harus ada 7 produk isi, dan biaya bahan paket terisi (recipe_count lebih dari 0).
SELECT p.name AS paket, COUNT(DISTINCT pc.component_id) AS jumlah_isi, c.recipe_count, c.unit_cost AS biaya_bahan
FROM products p
JOIN product_costs c ON c.product_id = p.id
LEFT JOIN product_components pc ON pc.package_id = p.id
WHERE p.name = 'Paket Alit (Semua Varian)'
GROUP BY p.name, c.recipe_count, c.unit_cost;
