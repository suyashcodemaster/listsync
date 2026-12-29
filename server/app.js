import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';
import { query } from './db.js';
import {
  validateAuthConfig, attachUser, isDevAuthEnabled, getGoogleClientId, requireAuth,
  verifyGoogleCredential, devLogin, setSessionCookie, clearSessionCookie,
} from './auth.js';
import {
  AppError, normalizeDomain, createList, getMyLists, getListDetail, updateList,
  joinList, updateEntry, deleteEntry, reviewEntry, getListForExport,
} from './listService.js';
import { formatWhatsAppText, buildCsv, streamPdf, sanitizeFilename } from './exportService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const EXPORT_FORMATS = new Set(['whatsapp', 'csv', 'pdf']);

function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'Request body must be a JSON object');
  }
}

function parseStr(value, field, minLen, maxLen) {
  if (typeof value !== 'string') throw new AppError(400, `${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new AppError(400, `${field} must be between ${minLen} and ${maxLen} characters`);
  }
  return trimmed;
}

function parseOptionalText(value, field, maxLen) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new AppError(400, `${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > maxLen) throw new AppError(400, `${field} must be at most ${maxLen} characters`);
  return trimmed || null;
}

function parseCapacity(value) {
  if (value === null || value === undefined || value === '') return null;
  let num = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) throw new AppError(400, 'Capacity must be an integer between 1 and 10000, or null');
    num = Number(trimmed);
  }
  if (typeof num !== 'number' || !Number.isInteger(num) || num < 1 || num > 10000) {
    throw new AppError(400, 'Capacity must be an integer between 1 and 10000, or null');
  }
  return num;
}

function parseAllowedDomain(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new AppError(400, 'Allowed domain must be a string or null');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 253) throw new AppError(400, 'Allowed domain must be at most 253 characters');
  const normalized = normalizeDomain(trimmed);
  if (!normalized || normalized.length > 253 || /[\s@]/.test(normalized)) throw new AppError(400, 'Allowed domain is invalid');
  const labels = normalized.split('.');
  if (labels.length < 2 || labels.some((l) => !DOMAIN_LABEL_RE.test(l))) {
    throw new AppError(400, 'Allowed domain must be a valid domain name (e.g. example.com)');
  }
  return normalized;
}

const parseBool = (value, field) => {
  if (typeof value !== 'boolean') throw new AppError(400, `${field} must be a boolean`);
  return value;
};

function parseFields(body, parsers) {
  requireObject(body);
  const out = {};
  for (const [k, parse] of Object.entries(parsers)) {
    if (Object.hasOwn(body, k)) out[k] = parse(body[k]);
  }
  if (Object.keys(out).length === 0) throw new AppError(400, 'No valid fields provided to update');
  return out;
}

const listParsers = {
  title: (v) => parseStr(v, 'Title', 2, 80),
  description: (v) => parseOptionalText(v, 'Description', 500) ?? '',
  capacity: parseCapacity,
  allowedDomain: parseAllowedDomain,
  requireApproval: (v) => parseBool(v, 'requireApproval'),
  allowPlusOne: (v) => parseBool(v, 'allowPlusOne'),
  isLocked: (v) => parseBool(v, 'isLocked'),
};
const entryParsers = {
  displayName: (v) => parseStr(v, 'Display name', 1, 50),
  guestName: (v) => parseOptionalText(v, 'Guest name', 50),
  note: (v) => parseOptionalText(v, 'Note', 30),
};

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

const api = express.Router();
api.get('/health', async (_req, res) => {
  try {
    validateAuthConfig();
  } catch (err) {
    return res.status(503).json({ ok: false, stage: 'config', code: typeof err?.code === 'string' ? err.code : 'INVALID_CONFIG' });
  }
  try {
    await query('SELECT 1');
    return res.json({ ok: true });
  } catch (err) {
    console.error('[health error]', { name: err?.name, code: err?.code, message: err?.message });
    const safeCode = typeof err?.code === 'string' && /^[A-Z0-9_]{1,48}$/.test(err.code) ? err.code : 'DB_ERROR';
    return res.status(503).json({ ok: false, stage: 'db', code: safeCode });
  }
});
// Validate env lazily on /api so Vercel surfaces a clear JSON 500 instead of crashing at boot.
api.use((_req, _res, next) => {
  try { validateAuthConfig(); return next(); } catch (err) { return next(err); }
});
api.use(attachUser);

api.post('/auth/google', async (req, res) => {
  requireObject(req.body);
  const cred = typeof req.body.credential === 'string' ? req.body.credential.trim() : '';
  if (!cred) throw new AppError(400, 'Google credential is required');
  const user = await verifyGoogleCredential(cred);
  setSessionCookie(res, user.id);
  res.json({ user });
});
api.post('/auth/dev-login', async (req, res) => {
  if (!isDevAuthEnabled()) return res.status(404).json({ error: 'Not found' });
  requireObject(req.body);
  const user = await devLogin(req.body.email, req.body.name);
  setSessionCookie(res, user.id);
  return res.json({ user });
});
api.get('/auth/me', (req, res) => res.json({ user: req.user || null, devAuthEnabled: isDevAuthEnabled(), googleClientId: getGoogleClientId() }));
api.post('/auth/logout', (_req, res) => { clearSessionCookie(res); res.json({ ok: true }); });

api.get('/lists/mine', requireAuth, async (req, res) => res.json(await getMyLists(req.user.id)));
api.post('/lists', requireAuth, async (req, res) => {
  requireObject(req.body);
  const input = {
    title: listParsers.title(req.body.title),
    description: listParsers.description(req.body.description),
    capacity: parseCapacity(req.body.capacity),
    allowedDomain: parseAllowedDomain(req.body.allowedDomain),
    requireApproval: req.body.requireApproval === undefined ? false : listParsers.requireApproval(req.body.requireApproval),
    allowPlusOne: req.body.allowPlusOne === undefined ? false : listParsers.allowPlusOne(req.body.allowPlusOne),
  };
  res.status(201).json({ list: (await createList(req.user, input)).list });
});
api.get('/lists/:slug', requireAuth, async (req, res) => res.json(await getListDetail(req.params.slug, req.user)));
api.patch('/lists/:slug', requireAuth, async (req, res) => {
  res.json({ list: (await updateList(req.params.slug, req.user, parseFields(req.body, listParsers))).list });
});

api.post('/lists/:slug/entries', requireAuth, async (req, res) => {
  requireObject(req.body);
  const input = {
    displayName: entryParsers.displayName(req.body.displayName),
    guestName: entryParsers.guestName(req.body.guestName),
    note: entryParsers.note(req.body.note),
  };
  const rawKey = req.get('X-Idempotency-Key');
  const key = rawKey ? rawKey.trim() || null : null;
  if (key && key.length > 128) throw new AppError(400, 'X-Idempotency-Key must be at most 128 characters');
  const { entry, replayed } = await joinList(req.params.slug, req.user, input, key);
  res.status(replayed ? 200 : 201).json({ entry, replayed });
});
api.patch('/lists/:slug/entries/:id', requireAuth, async (req, res) => {
  res.json({ entry: (await updateEntry(req.params.slug, req.params.id, req.user, parseFields(req.body, entryParsers))).entry });
});
api.delete('/lists/:slug/entries/:id', requireAuth, async (req, res) => {
  res.json({ ok: true, deletedId: (await deleteEntry(req.params.slug, req.params.id, req.user)).deletedId });
});
api.post('/lists/:slug/entries/:id/review', requireAuth, async (req, res) => {
  requireObject(req.body);
  if (req.body.decision !== 'approve' && req.body.decision !== 'reject') {
    throw new AppError(400, "Decision must be 'approve' or 'reject'");
  }
  res.json({ entry: (await reviewEntry(req.params.slug, req.params.id, req.user, req.body.decision)).entry });
});

api.get('/lists/:slug/export', requireAuth, async (req, res) => {
  const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';
  if (!EXPORT_FORMATS.has(format)) throw new AppError(400, "Invalid export format. Use 'whatsapp', 'csv', or 'pdf'");
  const data = await getListForExport(req.params.slug, req.user);
  const joinUrl = `${req.protocol}://${req.get('host')}/l/${encodeURIComponent(req.params.slug)}`;
  if (format === 'whatsapp') return res.type('text/plain; charset=utf-8').send(formatWhatsAppText(data, joinUrl));
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(data.list.title)}.csv"`);
    return res.send(buildCsv(data));
  }
  return streamPdf(data, res, joinUrl);
});

api.use((_req, res) => res.status(404).json({ error: 'API route not found' }));
app.use('/api', api);

const distDir = path.resolve(__dirname, '../client/dist');
const indexHtml = path.join(distDir, 'index.html');
if (!process.env.VERCEL && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path === '/api' || req.path.startsWith('/api/') || !fs.existsSync(indexHtml)) {
      return next();
    }
    return res.sendFile(indexHtml);
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  const raw = err?.status ?? err?.statusCode;
  const status = Number.isInteger(raw) && raw >= 400 && raw < 600 ? raw : 500;
  if (status >= 500) {
    console.error('[server error]', { method: req.method, path: req.path, name: err?.name, code: err?.code, message: err?.message });
    const show = (status === 503 || err?.expose === true) && typeof err?.message === 'string' && err.message;
    return res.status(status).json({ error: show ? err.message : 'Internal server error' });
  }
  return res.status(status).json({ error: err.message || 'Request failed' });
});

export default app;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validateAuthConfig();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`ListSync server listening on http://localhost:${port}`));
}
