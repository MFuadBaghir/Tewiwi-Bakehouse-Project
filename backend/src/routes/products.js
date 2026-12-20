import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, nonNegInt, posInt } from '../lib/validate.js';
import { costReason, r1 } from '../lib/costs.js';
import { packagesUsing, rebuildPackageRecipe, rebuildPackagesUsing } from '../lib/packages.js';

const createSchema = z.object({
  name: text('Nama produk', { max: 120 }),
  category: text('Kategori', { max: 60 }).default('Lainnya'),
  price: nonNegInt('Harga'),
  capacity_units: posInt('Unit kapasitas').default(1),
  shelf_life_note: optionalText('Catatan daya tahan', { max: 300 }).optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).default(true),
});
const updateSchema = createSchema.partial().extend({
  category: text('Kategori', { max: 60 }).optional(),
  capacity_units: posInt('Unit kapasitas').optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).optional(),
});

// Jumlah bahan per satu unit produk: maksimal 4 angka di belakang koma (kolom NUMERIC(12,4)).
const recipeQty = z
  .number({ required_error: 'Jumlah bahan wajib diisi', invalid_type_error: 'Jumlah bahan harus berupa angka' })
  .positive('Jumlah bahan harus lebih dari 0')
  .max(1_000_000, 'Jumlah bahan terlalu besar')
  .refine((v) => Math.abs(v * 10000 - Math.round(v * 10000)) < 1e-6, 'Jumlah bahan maksimal 4 angka di belakang koma');
// Isi paket: jumlah unit produk isi untuk SATU paket. Boleh pecahan (misalnya 0,25 untuk versi mini), maksimal 4 angka di belakang koma.
const componentQty = z
  .number({ required_error: 'Jumlah isi wajib diisi', invalid_type_error: 'Jumlah isi harus berupa angka' })
  .positive('Jumlah isi harus lebih dari 0')
  .max(1000, 'Jumlah isi terlalu besar')
  .refine((v) => Math.abs(v * 10000 - Math.round(v * 10000)) < 1e-6, 'Jumlah isi maksimal 4 angka di belakang koma');
const componentsSchema = z.object({
  items: z
    .array(
      z.object({
        component_id: z.number({ required_error: 'Produk isi wajib dipilih', invalid_type_error: 'Produk isi tidak valid' }).int().positive('Produk isi tidak valid'),
        quantity: componentQty,
      }),
      { required_error: 'Daftar isi paket wajib diisi', invalid_type_error: 'Daftar isi paket tidak valid' },
    )
    .max(30, 'Isi paket maksimal 30 produk'),
});

const recipeSchema = z.object({
  items: z
    .array(
      z.object({
        ingredient_id: z.number({ required_error: 'Bahan wajib dipilih', invalid_type_error: 'Bahan tidak valid' }).int().positive('Bahan tidak valid'),
        quantity: recipeQty,
      }),
      { required_error: 'Daftar bahan wajib diisi', invalid_type_error: 'Daftar bahan tidak valid' },
    )
    .max(40, 'Resep maksimal 40 bahan'),
});

const SELECT = `
  SELECT p.id, p.name, p.category, p.price, p.capacity_units, p.shelf_life_note, p.is_active, p.created_at, p.updated_at,
         pc.recipe_count, pc.unpriced_count, pc.unit_cost AS material_cost,
         (SELECT COUNT(*) FROM product_components x WHERE x.package_id = p.id)::int AS component_count
  FROM products p JOIN product_costs pc ON pc.product_id = p.id`;

// Biaya bahan dan margin per unit. Margin hanya dihitung bila resep lengkap dan semua bahan sudah berharga.
function withCost(row) {
  const { unpriced_count: unpriced, ...rest } = row;
  const reason = costReason({ recipe_count: row.recipe_count, unpriced_count: unpriced });
  const complete = reason === null;
  return {
    ...rest,
    unpriced_count: unpriced,
    is_package: row.component_count > 0,
    cost_reason: reason,
    cost_complete: complete,
    margin: complete ? row.price - row.material_cost : null,
    margin_pct: complete && row.price > 0 ? r1(((row.price - row.material_cost) / row.price) * 100) : null,
  };
}

async function fetchProduct(db, id) {
  const { rows } = await db.query(`${SELECT} WHERE p.id = $1`, [id]);
  if (rows.length === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
  return withCost(rows[0]);
}

async function fetchRecipe(db, id) {
  const product = await fetchProduct(db, id);
  const { rows } = await db.query(
    `SELECT x.*, CASE WHEN x.unit_cost IS NULL THEN NULL ELSE ROUND(x.quantity * x.unit_cost) END AS line_cost
     FROM (
       SELECT pi.ingredient_id, i.name, i.unit, i.is_active, pi.quantity, ingredient_price_on(i.id, 'infinity'::date) AS unit_cost
       FROM product_ingredients pi JOIN ingredients i ON i.id = pi.ingredient_id
       WHERE pi.product_id = $1
     ) x ORDER BY x.name`,
    [id],
  );
  return { product, lines: rows };
}

// Isi paket: produk isi, jumlah per satu paket, dan perkiraan biayanya (jumlah x biaya bahan produk isi, harga bahan terkini).
// Biaya paket yang sebenarnya ada di product.material_cost (dihitung dari resep gabungan, jadi bisa beda beberapa rupiah karena pembulatan).
async function fetchComponents(db, id) {
  const product = await fetchProduct(db, id);
  const { rows } = await db.query(
    `SELECT pc.component_id, p.name, p.is_active, pc.quantity, c.recipe_count, c.unpriced_count, c.unit_cost AS material_cost
     FROM product_components pc
     JOIN products p ON p.id = pc.component_id
     JOIN product_costs c ON c.product_id = pc.component_id
     WHERE pc.package_id = $1
     ORDER BY p.name`,
    [id],
  );
  const lines = rows.map((l) => ({ ...l, line_cost: Math.round(l.quantity * l.material_cost) }));
  return { product, lines };
}

// Daftar produk beserta biaya bahan dan margin (dipakai halaman Produk dan asisten Tanya Data).
export async function listProducts(db, { active } = {}) {
  const where = active === true ? 'WHERE p.is_active' : active === false ? 'WHERE NOT p.is_active' : '';
  const { rows } = await db.query(`${SELECT} ${where} ORDER BY p.category, p.name`);
  return rows.map(withCost);
}

export default function productsRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const active = req.query.active === 'true' ? true : req.query.active === 'false' ? false : undefined;
      res.json({ data: await listProducts(db, { active }) });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const p = parse(createSchema, req.body);
      try {
        const { rows } = await db.query(
          `INSERT INTO products (name, category, price, capacity_units, shelf_life_note, is_active)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [p.name, p.category, p.price, p.capacity_units, p.shelf_life_note ?? null, p.is_active],
        );
        res.status(201).json({ data: await fetchProduct(db, rows[0].id) });
      } catch (err) {
        throw mapDbError(err, 'Nama produk sudah dipakai');
      }
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      try {
        const { rowCount } = await db.query(
          `UPDATE products SET
             name = COALESCE($2, name),
             category = COALESCE($3, category),
             price = COALESCE($4, price),
             capacity_units = COALESCE($5, capacity_units),
             shelf_life_note = CASE WHEN $6::boolean THEN $7 ELSE shelf_life_note END,
             is_active = COALESCE($8, is_active),
             updated_at = now()
           WHERE id = $1`,
          [id, p.name ?? null, p.category ?? null, p.price ?? null, p.capacity_units ?? null, 'shelf_life_note' in p, p.shelf_life_note ?? null, p.is_active ?? null],
        );
        if (rowCount === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        res.json({ data: await fetchProduct(db, id) });
      } catch (err) {
        throw mapDbError(err, 'Nama produk sudah dipakai');
      }
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const usedIn = await packagesUsing(db, id);
      if (usedIn.length > 0) {
        throw new ApiError(409, 'PRODUCT_IN_PACKAGE', `Produk ini masih jadi isi paket ${usedIn.join(', ')}. Keluarkan dulu dari isi paket itu.`);
      }
      try {
        const { rowCount } = await db.query('DELETE FROM products WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        res.status(204).end();
      } catch (err) {
        if (err?.code === '23503') {
          throw new ApiError(409, 'PRODUCT_IN_USE', 'Produk sudah dipakai pada pesanan. Nonaktifkan produk ini saja.');
        }
        throw err;
      }
    }),
  );

  // Resep: bahan dan jumlahnya untuk satu unit produk.
  r.get(
    '/:id/recipe',
    ah(async (req, res) => {
      res.json({ data: await fetchRecipe(db, parseId(req.params.id)) });
    }),
  );

  // Mengganti seluruh resep sekaligus (daftar kosong menghapus resep).
  r.put(
    '/:id/recipe',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { items } = parse(recipeSchema, req.body);
      const ids = items.map((i) => i.ingredient_id);
      if (new Set(ids).size !== ids.length) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Satu bahan hanya boleh muncul sekali dalam resep. Gabungkan jumlahnya.');
      }
      await db.tx(async (c) => {
        const {
          rows: [product],
        } = await c.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [id]);
        if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        const {
          rows: [own],
        } = await c.query('SELECT COUNT(*)::int AS n FROM product_components WHERE package_id = $1', [id]);
        if (own.n > 0) {
          throw new ApiError(409, 'PACKAGE_RECIPE_AUTO', 'Resep paket disusun otomatis dari isi paket. Ubah lewat tombol Isi paket, bukan lewat resep.');
        }
        if (ids.length === 0) {
          const usedIn = await packagesUsing(c, id);
          if (usedIn.length > 0) {
            throw new ApiError(409, 'PRODUCT_IN_PACKAGE', `Resep tidak bisa dikosongkan karena produk ini jadi isi paket ${usedIn.join(', ')}. Keluarkan dulu dari isi paket itu.`);
          }
        }
        if (ids.length > 0) {
          const { rows: found } = await c.query('SELECT id, name, is_active FROM ingredients WHERE id = ANY($1::int[])', [ids]);
          if (found.length !== ids.length) throw new ApiError(400, 'INGREDIENT_NOT_FOUND', 'Ada bahan pada resep yang tidak ditemukan');
          const { rows: existing } = await c.query('SELECT ingredient_id FROM product_ingredients WHERE product_id = $1', [id]);
          const had = new Set(existing.map((e) => e.ingredient_id));
          const inactive = found.filter((f) => !f.is_active && !had.has(f.id));
          if (inactive.length > 0) {
            throw new ApiError(400, 'INGREDIENT_INACTIVE', `Bahan nonaktif tidak bisa ditambahkan ke resep: ${inactive.map((f) => f.name).join(', ')}`);
          }
        }
        await c.query('DELETE FROM product_ingredients WHERE product_id = $1', [id]);
        for (const it of items) {
          await c.query('INSERT INTO product_ingredients (product_id, ingredient_id, quantity) VALUES ($1, $2, $3)', [id, it.ingredient_id, it.quantity]);
        }
        // Paket yang memakai produk ini mengikuti resep barunya.
        await rebuildPackagesUsing(c, id);
      });
      res.json({ data: await fetchRecipe(db, id) });
    }),
  );

  // Isi paket: produk lain yang menyusun sebuah paket. Resep paket ikut disusun otomatis dari sini.
  r.get(
    '/:id/components',
    ah(async (req, res) => {
      res.json({ data: await fetchComponents(db, parseId(req.params.id)) });
    }),
  );

  // Mengganti seluruh isi paket sekaligus (daftar kosong menjadikan produk ini bukan paket lagi dan mengosongkan resepnya).
  r.put(
    '/:id/components',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { items } = parse(componentsSchema, req.body);
      const ids = items.map((i) => i.component_id);
      if (new Set(ids).size !== ids.length) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Satu produk hanya boleh muncul sekali di isi paket. Gabungkan jumlahnya.');
      }
      if (ids.includes(id)) throw new ApiError(400, 'VALIDATION_ERROR', 'Paket tidak bisa berisi dirinya sendiri');
      await db.tx(async (c) => {
        const {
          rows: [product],
        } = await c.query('SELECT id, name FROM products WHERE id = $1 FOR UPDATE', [id]);
        if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        const {
          rows: [had],
        } = await c.query('SELECT COUNT(*)::int AS n FROM product_components WHERE package_id = $1', [id]);
        if (ids.length === 0 && had.n === 0) return; // bukan paket dan tetap bukan paket: resep biasa dibiarkan

        if (ids.length > 0) {
          const usedIn = await packagesUsing(c, id);
          if (usedIn.length > 0) {
            throw new ApiError(409, 'PRODUCT_IN_PACKAGE', `${product.name} jadi isi paket ${usedIn.join(', ')}, jadi tidak bisa dijadikan paket. Paket di dalam paket belum didukung.`);
          }
          const { rows: found } = await c.query(
            `SELECT p.id, p.name,
                    (SELECT COUNT(*) FROM product_components x WHERE x.package_id = p.id)::int AS own_components,
                    (SELECT COUNT(*) FROM product_ingredients pi WHERE pi.product_id = p.id)::int AS recipe_lines
             FROM products p WHERE p.id = ANY($1::int[])`,
            [ids],
          );
          if (found.length !== ids.length) throw new ApiError(400, 'PRODUCT_NOT_FOUND', 'Ada produk isi yang tidak ditemukan');
          const nested = found.filter((f) => f.own_components > 0);
          if (nested.length > 0) {
            throw new ApiError(400, 'VALIDATION_ERROR', `Paket tidak bisa dipakai sebagai isi paket lain: ${nested.map((f) => f.name).join(', ')}`);
          }
          const noRecipe = found.filter((f) => f.recipe_lines === 0);
          if (noRecipe.length > 0) {
            throw new ApiError(400, 'RECIPE_MISSING', `Isi resep dulu untuk: ${noRecipe.map((f) => f.name).join(', ')}. Biaya paket dihitung dari resep produk isinya.`);
          }
        }

        await c.query('DELETE FROM product_components WHERE package_id = $1', [id]);
        for (const it of items) {
          await c.query('INSERT INTO product_components (package_id, component_id, quantity) VALUES ($1, $2, $3)', [id, it.component_id, it.quantity]);
        }
        await rebuildPackageRecipe(c, id);
      });
      res.json({ data: await fetchComponents(db, id) });
    }),
  );

  return r;
}
