import { getToken, clearToken } from './session.js';

const BASE = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

function toQuery(query) {
  const params = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const s = params.toString();
  return s ? `?${s}` : '';
}

export async function api(path, { method = 'GET', body, query } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${BASE}${path}${toQuery(query)}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Tidak dapat terhubung ke server. Pastikan backend sudah berjalan.');
  }
  if (res.status === 204) return null;
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    /* tubuh kosong atau bukan JSON */
  }
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      clearToken();
      onUnauthorized();
    }
    const e = payload?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Terjadi kesalahan', e?.details);
  }
  return payload;
}

export const get = (path, query) => api(path, { query }).then((r) => r.data ?? r);
export const post = (path, body) => api(path, { method: 'POST', body }).then((r) => r?.data ?? r);
export const put = (path, body) => api(path, { method: 'PUT', body }).then((r) => r?.data ?? r);
export const patch = (path, body) => api(path, { method: 'PATCH', body }).then((r) => r?.data ?? r);
export const del = (path) => api(path, { method: 'DELETE' });
