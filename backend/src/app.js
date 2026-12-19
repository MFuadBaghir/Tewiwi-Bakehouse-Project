import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { requireAuth, requireRole } from './middleware/auth.js';
import { notFound, errorHandler } from './middleware/error.js';
import authRouter from './routes/auth.js';
import productsRouter from './routes/products.js';
import schedulesRouter from './routes/schedules.js';
import ordersRouter from './routes/orders.js';
import productionRouter from './routes/production.js';
import ingredientsRouter from './routes/ingredients.js';
import revenueRouter from './routes/revenue.js';
import dashboardRouter from './routes/dashboard.js';
import employeesRouter from './routes/employees.js';
import payrollRouter from './routes/payroll.js';
import chatRouter from './routes/chat.js';

export function createApp({ db, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: '100kb' }));

  const ctx = { db, config };
  const auth = requireAuth(config);

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRouter(ctx));

  app.use('/api/products', auth, productsRouter(ctx));
  app.use('/api/schedules', auth, schedulesRouter(ctx));
  app.use('/api/orders', auth, ordersRouter(ctx));
  app.use('/api/production', auth, productionRouter(ctx));
  app.use('/api/ingredients', auth, ingredientsRouter(ctx));
  app.use('/api/revenue', auth, revenueRouter(ctx));
  app.use('/api/dashboard', auth, dashboardRouter(ctx));
  app.use('/api/chat', auth, chatRouter(ctx));
  // Data gaji bersifat sensitif: hanya owner.
  const ownerOnly = requireRole('owner');
  app.use('/api/employees', auth, ownerOnly, employeesRouter(ctx));
  app.use('/api/payroll', auth, ownerOnly, payrollRouter(ctx));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
