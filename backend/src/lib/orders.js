import { ApiError } from './errors.js';
import { today } from './clock.js';

// Status yang dihitung sebagai "terkonfirmasi dan tidak dibatalkan" untuk estimasi omzet.
export const REVENUE_STATUSES = ['terkonfirmasi', 'diproduksi', 'dikirim', 'selesai'];
// Pesanan hanya dapat diubah sebelum produksi dimulai.
export const EDITABLE_STATUSES = ['menunggu', 'terkonfirmasi'];

export const TRANSITIONS = {
  menunggu: ['terkonfirmasi', 'dibatalkan'],
  terkonfirmasi: ['diproduksi', 'dibatalkan'],
  diproduksi: ['dikirim', 'dibatalkan'],
  dikirim: ['selesai'],
  selesai: [],
  dibatalkan: [],
};

const ORDER_SELECT = `
  SELECT o.id, o.code, o.customer_label, o.channel, o.status, o.notes,
         o.created_at, o.updated_at, o.cancelled_at,
         s.id AS schedule_id, s.delivery_date,
         COALESCE((SELECT SUM(oi.unit_price * oi.quantity) FROM order_items oi WHERE oi.order_id = o.id), 0)::int AS total_amount,
         COALESCE((SELECT SUM(oi.quantity * oi.capacity_units) FROM order_items oi WHERE oi.order_id = o.id), 0)::int AS total_units
  FROM orders o
  JOIN delivery_schedules s ON s.id = o.schedule_id
`;

async function attachItems(db, rows) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const { rows: items } = await db.query(
    `SELECT id, order_id, product_id, product_name, unit_price, quantity, capacity_units
     FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id`,
    [ids],
  );
  const byOrder = new Map();
  for (const it of items) {
    if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
    byOrder.get(it.order_id).push({
      id: it.id,
      product_id: it.product_id,
      product_name: it.product_name,
      unit_price: it.unit_price,
      quantity: it.quantity,
      subtotal: it.unit_price * it.quantity,
    });
  }
  return rows.map((r) => ({ ...r, items: byOrder.get(r.id) ?? [] }));
}

export async function listOrders(db, { status, scheduleId, from, to, q, limit = 200 }) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (status) add('o.status = ?', status);
  if (scheduleId) add('o.schedule_id = ?', scheduleId);
  if (from) add('s.delivery_date >= ?', from);
  if (to) add('s.delivery_date <= ?', to);
  if (q) {
    params.push(`%${q}%`);
    where.push(`(o.code ILIKE $${params.length} OR o.customer_label ILIKE $${params.length})`);
  }
  params.push(limit);
  const sql = `${ORDER_SELECT}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY s.delivery_date DESC, o.id DESC
    LIMIT $${params.length}`;
  const { rows } = await db.query(sql, params);
  return attachItems(db, rows);
}

export async function getOrder(db, id) {
  const { rows } = await db.query(`${ORDER_SELECT} WHERE o.id = $1`, [id]);
  if (rows.length === 0) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan');
  return (await attachItems(db, rows))[0];
}

function mergeItems(items) {
  const map = new Map();
  for (const it of items) map.set(it.product_id, (map.get(it.product_id) ?? 0) + it.quantity);
  return [...map.entries()].map(([product_id, quantity]) => ({ product_id, quantity }));
}

async function loadProducts(c, ids) {
  const { rows } = await c.query('SELECT id, name, price, capacity_units, is_active FROM products WHERE id = ANY($1::int[])', [ids]);
  return new Map(rows.map((p) => [p.id, p]));
}

// Mengunci jadwal, menghitung sisa kapasitas, dan menolak bila pesanan melebihi batas.
async function assertCapacity(c, { scheduleId, lines, excludeOrderId = null, requireOpen = true }) {
  const {
    rows: [schedule],
  } = await c.query('SELECT id, delivery_date, capacity, is_open FROM delivery_schedules WHERE id = $1 FOR UPDATE', [scheduleId]);
  if (!schedule) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kirim tidak ditemukan');
  if (requireOpen && !schedule.is_open) {
    throw new ApiError(409, 'SCHEDULE_CLOSED', `Jadwal kirim ${schedule.delivery_date} sudah ditutup untuk pesanan baru`);
  }
  const {
    rows: [{ used }],
  } = await c.query(
    `SELECT COALESCE(SUM(oi.quantity * oi.capacity_units), 0)::int AS used
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan' AND o.id IS DISTINCT FROM $2::int`,
    [scheduleId, excludeOrderId],
  );
  const requested = lines.reduce((sum, l) => sum + l.quantity * l.capacity_units, 0);
  const remaining = schedule.capacity - used;
  if (requested > remaining) {
    const { rows: alternatives } = await c.query(
      `SELECT s.id, s.delivery_date, s.label, s.capacity,
              s.capacity - COALESCE(SUM(oi.quantity * oi.capacity_units) FILTER (WHERE o.status <> 'dibatalkan' AND o.id IS DISTINCT FROM $3::int), 0)::int AS remaining
       FROM delivery_schedules s
       LEFT JOIN orders o ON o.schedule_id = s.id
       LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE s.is_open AND s.id <> $1 AND s.delivery_date >= $2
       GROUP BY s.id
       HAVING s.capacity - COALESCE(SUM(oi.quantity * oi.capacity_units) FILTER (WHERE o.status <> 'dibatalkan' AND o.id IS DISTINCT FROM $3::int), 0)::int >= $4
       ORDER BY s.delivery_date
       LIMIT 5`,
      [scheduleId, today(), excludeOrderId, requested],
    );
    throw new ApiError(
      409,
      'CAPACITY_EXCEEDED',
      `Kapasitas jadwal ${schedule.delivery_date} tidak cukup: tersisa ${Math.max(remaining, 0)}, dibutuhkan ${requested}`,
      { schedule_id: schedule.id, delivery_date: schedule.delivery_date, capacity: schedule.capacity, used, remaining: Math.max(remaining, 0), requested, alternatives },
    );
  }
  return schedule;
}

export async function createOrder(db, user, input) {
  const id = await db.tx(async (c) => {
    const items = mergeItems(input.items);
    const products = await loadProducts(c, items.map((i) => i.product_id));
    const lines = items.map((i) => {
      const p = products.get(i.product_id);
      if (!p) throw new ApiError(400, 'PRODUCT_NOT_FOUND', `Produk dengan ID ${i.product_id} tidak ditemukan`);
      if (!p.is_active) throw new ApiError(400, 'PRODUCT_INACTIVE', `Produk "${p.name}" sedang tidak dijual`);
      return { product_id: p.id, product_name: p.name, unit_price: p.price, capacity_units: p.capacity_units, quantity: i.quantity };
    });
    await assertCapacity(c, { scheduleId: input.schedule_id, lines });

    const {
      rows: [{ id: newId }],
    } = await c.query(`SELECT nextval(pg_get_serial_sequence('orders', 'id'))::int AS id`);
    const code = `TW-${String(newId).padStart(4, '0')}`;
    await c.query(
      `INSERT INTO orders (id, code, customer_label, channel, schedule_id, status, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [newId, code, input.customer_label, input.channel, input.schedule_id, input.status ?? 'menunggu', input.notes ?? null, user?.id ?? null],
    );
    await insertItems(c, newId, lines);
    return newId;
  });
  return getOrder(db, id);
}

async function insertItems(c, orderId, lines) {
  for (const l of lines) {
    await c.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, capacity_units, quantity)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, l.product_id, l.product_name, l.unit_price, l.capacity_units, l.quantity],
    );
  }
}

export async function updateOrder(db, id, patch) {
  await db.tx(async (c) => {
    const {
      rows: [order],
    } = await c.query('SELECT id, status, schedule_id FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan');
    if (!EDITABLE_STATUSES.includes(order.status)) {
      throw new ApiError(409, 'ORDER_LOCKED', 'Pesanan yang sudah diproduksi, dikirim, selesai, atau dibatalkan tidak dapat diubah');
    }

    const scheduleId = patch.schedule_id ?? order.schedule_id;
    const scheduleChanged = scheduleId !== order.schedule_id;
    let lines = null;

    const { rows: existing } = await c.query(
      'SELECT product_id, product_name, unit_price, capacity_units, quantity FROM order_items WHERE order_id = $1 ORDER BY id',
      [id],
    );

    if (patch.items) {
      const items = mergeItems(patch.items);
      const products = await loadProducts(c, items.map((i) => i.product_id));
      const old = new Map(existing.map((e) => [e.product_id, e]));
      lines = items.map((i) => {
        const prev = old.get(i.product_id);
        if (prev) {
          // Produk yang sudah ada pada pesanan mempertahankan harga yang tersimpan.
          return { ...prev, quantity: i.quantity };
        }
        const p = products.get(i.product_id);
        if (!p) throw new ApiError(400, 'PRODUCT_NOT_FOUND', `Produk dengan ID ${i.product_id} tidak ditemukan`);
        if (!p.is_active) throw new ApiError(400, 'PRODUCT_INACTIVE', `Produk "${p.name}" sedang tidak dijual`);
        return { product_id: p.id, product_name: p.name, unit_price: p.price, capacity_units: p.capacity_units, quantity: i.quantity };
      });
    }

    if (lines || scheduleChanged) {
      await assertCapacity(c, {
        scheduleId,
        lines: lines ?? existing,
        excludeOrderId: id,
        requireOpen: scheduleChanged,
      });
    }

    await c.query(
      `UPDATE orders SET
         customer_label = COALESCE($2, customer_label),
         channel        = COALESCE($3, channel),
         schedule_id    = $4,
         notes          = CASE WHEN $5::boolean THEN $6 ELSE notes END,
         updated_at     = now()
       WHERE id = $1`,
      [id, patch.customer_label ?? null, patch.channel ?? null, scheduleId, 'notes' in patch, patch.notes ?? null],
    );

    if (lines) {
      await c.query('DELETE FROM order_items WHERE order_id = $1', [id]);
      await insertItems(c, id, lines);
    }
  });
  return getOrder(db, id);
}

export async function changeStatus(db, id, nextStatus) {
  await db.tx(async (c) => {
    const {
      rows: [order],
    } = await c.query('SELECT id, status FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan');
    const allowed = TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        `Status "${order.status}" tidak dapat langsung menjadi "${nextStatus}"`,
        { from: order.status, to: nextStatus, allowed },
      );
    }
    await c.query(
      `UPDATE orders SET status = $2, updated_at = now(),
         cancelled_at = CASE WHEN $2 = 'dibatalkan' THEN now() ELSE cancelled_at END
       WHERE id = $1`,
      [id, nextStatus],
    );
  });
  return getOrder(db, id);
}
