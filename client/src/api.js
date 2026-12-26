export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export async function apiFetch(path, options = {}) {
  const { headers: rawHeaders, body: rawBody, ...rest } = options;
  const headers = new Headers(rawHeaders || undefined);

  let body = rawBody;
  if (isPlainObject(rawBody)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    body = JSON.stringify(rawBody);
  }

  const res = await fetch(path, {
    ...rest,
    headers,
    body,
    credentials: 'include',
  });

  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  let data = null;
  let text = '';
  if (isJson) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    try {
      text = await res.text();
    } catch {
      text = '';
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      res.statusText ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return isJson ? data : text;
}

export const api = {
  getMe: () => apiFetch('/api/auth/me'),

  loginGoogle: (credential) =>
    apiFetch('/api/auth/google', {
      method: 'POST',
      body: { credential },
    }),

  devLogin: (email, name) =>
    apiFetch('/api/auth/dev-login', {
      method: 'POST',
      body: { email, name },
    }),

  logout: () =>
    apiFetch('/api/auth/logout', {
      method: 'POST',
    }),

  getMyLists: () => apiFetch('/api/lists/mine'),

  createList: (data) =>
    apiFetch('/api/lists', {
      method: 'POST',
      body: data,
    }),

  getList: (slug) => apiFetch(`/api/lists/${encodeURIComponent(slug)}`),

  updateList: (slug, data) =>
    apiFetch(`/api/lists/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: data,
    }),

  joinList: (slug, data, idempotencyKey) => {
    const headers = idempotencyKey
      ? { 'X-Idempotency-Key': idempotencyKey }
      : undefined;
    return apiFetch(`/api/lists/${encodeURIComponent(slug)}/entries`, {
      method: 'POST',
      body: data,
      headers,
    });
  },

  updateEntry: (slug, entryId, data) =>
    apiFetch(
      `/api/lists/${encodeURIComponent(slug)}/entries/${encodeURIComponent(entryId)}`,
      {
        method: 'PATCH',
        body: data,
      }
    ),

  deleteEntry: (slug, entryId) =>
    apiFetch(
      `/api/lists/${encodeURIComponent(slug)}/entries/${encodeURIComponent(entryId)}`,
      {
        method: 'DELETE',
      }
    ),

  reviewEntry: (slug, entryId, decision) =>
    apiFetch(
      `/api/lists/${encodeURIComponent(slug)}/entries/${encodeURIComponent(entryId)}/review`,
      {
        method: 'POST',
        body: { decision },
      }
    ),

  exportWhatsApp: async (slug) => {
    const result = await apiFetch(
      `/api/lists/${encodeURIComponent(slug)}/export?format=whatsapp`,
      { headers: { Accept: 'text/plain' } }
    );
    return typeof result === 'string' ? result : '';
  },

  exportUrl: (slug, format) =>
    `/api/lists/${encodeURIComponent(slug)}/export?format=${encodeURIComponent(format)}`,
};
