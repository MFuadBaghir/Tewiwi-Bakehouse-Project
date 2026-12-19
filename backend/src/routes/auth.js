import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse, text } from '../lib/validate.js';
import { requireAuth } from '../middleware/auth.js';

const loginSchema = z.object({ username: text('Nama pengguna', { max: 60 }), password: text('Kata sandi', { max: 200 }) });

export default function authRouter({ db, config }) {
  const r = Router();

  r.post(
    '/login',
    ah(async (req, res) => {
      const { username, password } = parse(loginSchema, req.body);
      const { rows } = await db.query('SELECT id, username, name, role, password_hash FROM users WHERE username = $1', [username.toLowerCase()]);
      const user = rows[0];
      // Pesan sama untuk nama pengguna salah dan kata sandi salah.
      const ok = user && (await bcrypt.compare(password, user.password_hash));
      if (!ok) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Nama pengguna atau kata sandi salah');
      const token = jwt.sign({ username: user.username, name: user.name, role: user.role }, config.jwtSecret, {
        subject: String(user.id),
        expiresIn: config.jwtExpiresIn,
      });
      res.json({ token, user: { id: user.id, username: user.username, name: user.name, role: user.role } });
    }),
  );

  r.get('/me', requireAuth(config), (req, res) => res.json({ user: req.user }));

  return r;
}
