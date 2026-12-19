// Token login disimpan di penyimpanan browser. Semua akses dibungkus try/catch
// karena penyimpanan bisa diblokir (mode privat) dan aplikasi tetap harus berjalan.
const KEY = 'tewiwi.token';
let memoryToken = null;

export function getToken() {
  try {
    return localStorage.getItem(KEY) ?? memoryToken;
  } catch {
    return memoryToken;
  }
}

export function setToken(token) {
  memoryToken = token;
  try {
    localStorage.setItem(KEY, token);
  } catch {
    /* abaikan */
  }
}

export function clearToken() {
  memoryToken = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* abaikan */
  }
}
