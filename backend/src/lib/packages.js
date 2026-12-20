// Paket produk (misalnya Paket Alit) = beberapa produk lain dalam jumlah tertentu.
// Resep paket TIDAK diketik manual: ia disusun dari resep produk isinya (jumlah isi x jumlah bahan produk isi),
// lalu disimpan di product_ingredients seperti resep biasa. Dengan begitu biaya bahan (HPP), kebutuhan bahan di rekap
// produksi, pemakaian stok, omzet, dan laba memakai jalur hitung yang sama dengan produk lain, tanpa rumus khusus.
// Terkecil yang masih muat di kolom NUMERIC(12,4); mencegah bahan yang sangat sedikit hilang karena pembulatan ke 0.
const MIN_QTY = 0.0001;

// Menyusun ulang resep sebuah paket dari isi paketnya. Panggil di dalam transaksi (client), setelah mengunci baris produk.
export async function rebuildPackageRecipe(c, packageId) {
  await c.query('DELETE FROM product_ingredients WHERE product_id = $1', [packageId]);
  await c.query(
    `INSERT INTO product_ingredients (product_id, ingredient_id, quantity)
     SELECT pc.package_id, pi.ingredient_id, GREATEST(ROUND(SUM(pc.quantity * pi.quantity), 4), ${MIN_QTY})
     FROM product_components pc
     JOIN product_ingredients pi ON pi.product_id = pc.component_id
     WHERE pc.package_id = $1
     GROUP BY pc.package_id, pi.ingredient_id`,
    [packageId],
  );
}

// Menyusun ulang resep semua paket yang memakai produk ini sebagai isi (dipanggil setelah resep produk ini berubah).
export async function rebuildPackagesUsing(c, componentId) {
  const { rows } = await c.query('SELECT DISTINCT package_id FROM product_components WHERE component_id = $1 ORDER BY package_id', [componentId]);
  for (const { package_id: id } of rows) {
    await c.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [id]);
    await rebuildPackageRecipe(c, id);
  }
  return rows.map((r) => r.package_id);
}

// Nama paket yang memakai produk ini sebagai isi (kosong bila produk bukan isi paket mana pun).
export async function packagesUsing(db, componentId) {
  const { rows } = await db.query(
    `SELECT p.name FROM product_components pc JOIN products p ON p.id = pc.package_id WHERE pc.component_id = $1 ORDER BY p.name`,
    [componentId],
  );
  return rows.map((r) => r.name);
}
