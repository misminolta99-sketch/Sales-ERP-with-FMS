// Tiny wrapper around fetch for talking to our API.
// - Always sends the login cookie (credentials: 'include').
// - Throws an ApiError with the server's { error } message on failure,
//   so components can simply show err.message.
const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your internet connection.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data;
}

// Shortcuts
api.get = (path, opts) => api(path, { ...opts, method: 'GET' });
api.post = (path, body, opts) => api(path, { ...opts, method: 'POST', body: body ?? {} });
api.patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body: body ?? {} });
api.del = (path, opts) => api(path, { ...opts, method: 'DELETE' });
