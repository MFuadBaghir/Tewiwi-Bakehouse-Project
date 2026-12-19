import jwt from 'jsonwebtoken';
import { ApiError } from '../lib/errors.js';

export function requireAuth(config) {
  return (req, _res, next) => {
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Silakan masuk terlebih dahulu'));
    }
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      req.user = { id: payload.sub, username: payload.username, name: payload.name, role: payload.role };
      return next();
    } catch {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Sesi sudah berakhir, silakan masuk lagi'));
    }
  };
}
