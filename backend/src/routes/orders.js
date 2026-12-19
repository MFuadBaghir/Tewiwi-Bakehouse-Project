import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../lib/errors.js';
import { parse, parseId, text, optionalText, posInt, isoDate, CHANNELS, ORDER_STATUSES } from '../lib/validate.js';
import { listOrders, getOrder, createOrder, updateOrder, changeStatus } from '../lib/orders.js';

const itemSchema = z.object({
  product_id: posInt('Produk'),
  quantity: posInt('Jumlah'),
});
const itemsSchema = z.array(itemSchema, { required_error: 'Item pesanan wajib diisi', invalid_type_error: 'Item pesanan tidak valid' }).min(1, 'Pesanan harus memiliki minimal satu produk');
const channel = z.enum(CHANNELS, { errorMap: () => ({ message: `Kanal pesanan harus salah satu dari: ${CHANNELS.join(', ')}` }) });

const createSchema = z.object({
  customer_label: text('Label pemesan', { max: 80 }),
  channel,
  schedule_id: posInt('Jadwal kirim'),
  items: itemsSchema,
  notes: optionalText('Catatan', { max: 500 }).optional(),
  status: z.enum(['menunggu', 'terkonfirmasi'], { errorMap: () => ({ message: 'Status awal harus menunggu atau terkonfirmasi' }) }).optional(),
});
const updateSchema = z.object({
  customer_label: text('Label pemesan', { max: 80 }).optional(),
  channel: channel.optional(),
  schedule_id: posInt('Jadwal kirim').optional(),
  items: itemsSchema.optional(),
  notes: optionalText('Catatan', { max: 500 }).optional(),
});
const statusSchema = z.object({
  status: z.enum(ORDER_STATUSES, { errorMap: () => ({ message: `Status harus salah satu dari: ${ORDER_STATUSES.join(', ')}` }) }),
});
const listQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  schedule_id: z.coerce.number().int().positive().optional(),
  from: isoDate('Tanggal awal').optional(),
  to: isoDate('Tanggal akhir').optional(),
  q: z.string().trim().max(80).optional(),
});

export default function ordersRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const q = parse(listQuery, req.query);
      const data = await listOrders(db, { status: q.status, scheduleId: q.schedule_id, from: q.from, to: q.to, q: q.q });
      res.json({ data });
    }),
  );

  r.get(
    '/:id',
    ah(async (req, res) => {
      res.json({ data: await getOrder(db, parseId(req.params.id)) });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const input = parse(createSchema, req.body);
      res.status(201).json({ data: await createOrder(db, req.user, input) });
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const patch = parse(updateSchema, req.body);
      res.json({ data: await updateOrder(db, parseId(req.params.id), patch) });
    }),
  );

  r.patch(
    '/:id/status',
    ah(async (req, res) => {
      const { status } = parse(statusSchema, req.body);
      res.json({ data: await changeStatus(db, parseId(req.params.id), status) });
    }),
  );

  r.post(
    '/:id/cancel',
    ah(async (req, res) => {
      res.json({ data: await changeStatus(db, parseId(req.params.id), 'dibatalkan') });
    }),
  );

  return r;
}
