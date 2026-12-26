export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const isPlainObject = (v) =>
  v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));

export async function apiFetch(path, options = {}) {
  const { headers: rawHeaders, body: rawBody, ...rest } = options;
  const headers = new Headers(rawHeaders || undefined);
  let body = rawBody;

  if (isPlainObject(rawBody)) {
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    body = JSON.stringify(rawBody);
  }

  const res = await fetch(path, { ...rest, headers, body, credentials: 'include' });
  if (res.status === 204) return null;

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const payload = await (isJson ? res.json() : res.text()).catch(() => (isJson ? null : ''));

  if (!res.ok) {
    const msg = (isJson && typeof payload?.error === 'string' && payload.error) || res.statusText || `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return payload;
}

const enc = encodeURIComponent;
const listUrl = (slug, tail = '') => `/api/lists/${enc(slug)}${tail}`;
const jsonReq = (method, body, headers) => ({ method, body, ...(headers ? { headers } : {}) });

export const api = {
  getMe: () => apiFetch('/api/auth/me'),
  loginGoogle: (credential) => apiFetch('/api/auth/google', jsonReq('POST', { credential })),
  devLogin: (email, name) => apiFetch('/api/auth/dev-login', jsonReq('POST', { email, name })),
  logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),

  getMyLists: () => apiFetch('/api/lists/mine'),
  createList: (data) => apiFetch('/api/lists', jsonReq('POST', data)),
  getList: (slug) => apiFetch(listUrl(slug)),
  updateList: (slug, data) => apiFetch(listUrl(slug), jsonReq('PATCH', data)),

  joinList: (slug, data, idempotencyKey) =>
    apiFetch(listUrl(slug, '/entries'), jsonReq('POST', data, idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : undefined)),
  updateEntry: (slug, entryId, data) =>
    apiFetch(listUrl(slug, `/entries/${enc(entryId)}`), jsonReq('PATCH', data)),
  deleteEntry: (slug, entryId) =>
    apiFetch(listUrl(slug, `/entries/${enc(entryId)}`), { method: 'DELETE' }),
  reviewEntry: (slug, entryId, decision) =>
    apiFetch(listUrl(slug, `/entries/${enc(entryId)}/review`), jsonReq('POST', { decision })),

  exportWhatsApp: async (slug) => {
    const result = await apiFetch(listUrl(slug, '/export?format=whatsapp'), { headers: { Accept: 'text/plain' } });
    return typeof result === 'string' ? result : '';
  },
  exportUrl: (slug, format) => listUrl(slug, `/export?format=${enc(format)}`),
};
