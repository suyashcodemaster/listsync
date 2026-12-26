import express from 'express';
import {
  isDevAuthEnabled,
  getGoogleClientId,
  requireAuth,
  verifyGoogleCredential,
  devLogin,
  setSessionCookie,
  clearSessionCookie,
} from './auth.js';
import { subscribe, broadcast } from './sse.js';
import {
  AppError,
  normalizeDomain,
  createList,
  getMyLists,
  getListDetail,
  updateList,
  joinList,
  updateEntry,
  deleteEntry,
  reviewEntry,
  getListForExport,
} from './listService.js';
import {
  formatWhatsAppText,
  buildCsv,
  streamPdf,
  sanitizeFilename,
} from './exportService.js';

export const router = express.Router();

const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const EXPORT_FORMATS = new Set(['whatsapp', 'csv', 'pdf']);

function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'Request body must be a JSON object');
  }
}

function parseTitle(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Title must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 80) {
    throw new AppError(400, 'Title must be between 2 and 80 characters');
  }
  return trimmed;
}

function parseDescription(value) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new AppError(400, 'Description must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length > 500) {
    throw new AppError(400, 'Description must be at most 500 characters');
  }
  return trimmed;
}

function parseCapacity(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  let num = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return null;
    }
    if (!/^\d+$/.test(trimmed)) {
      throw new AppError(400, 'Capacity must be an integer between 1 and 10000, or null');
    }
    num = Number(trimmed);
  }
  if (typeof num !== 'number' || !Number.isInteger(num) || num < 1 || num > 10000) {
    throw new AppError(400, 'Capacity must be an integer between 1 and 10000, or null');
  }
  return num;
}

function parseAllowedDomain(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AppError(400, 'Allowed domain must be a string or null');
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed.length > 253) {
    throw new AppError(400, 'Allowed domain must be at most 253 characters');
  }
  const normalized = normalizeDomain(trimmed);
  if (!normalized || normalized.length > 253 || /[\s@]/.test(normalized)) {
    throw new AppError(400, 'Allowed domain is invalid');
  }
  const labels = normalized.split('.');
  if (labels.length < 2 || labels.some((label) => !DOMAIN_LABEL_RE.test(label))) {
    throw new AppError(400, 'Allowed domain must be a valid domain name (e.g. example.com)');
  }
  return normalized;
}

function parseBoolean(value, fieldName) {
  if (typeof value !== 'boolean') {
    throw new AppError(400, `${fieldName} must be a boolean`);
  }
  return value;
}

function parseDisplayName(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Display name must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 50) {
    throw new AppError(400, 'Display name must be between 1 and 50 characters');
  }
  return trimmed;
}

function parseOptionalText(value, fieldName, maxLen) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AppError(400, `${fieldName} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed.length > maxLen) {
    throw new AppError(400, `${fieldName} must be at most ${maxLen} characters`);
  }
  return trimmed;
}

function parseDecision(value) {
  if (value !== 'approve' && value !== 'reject') {
    throw new AppError(400, "Decision must be 'approve' or 'reject'");
  }
  return value;
}

function parseIdempotencyKey(req) {
  const raw = req.get('X-Idempotency-Key');
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed.length > 128) {
    throw new AppError(400, 'X-Idempotency-Key must be at most 128 characters');
  }
  return trimmed;
}

function parseListCreate(body) {
  requireObject(body);
  return {
    title: parseTitle(body.title),
    description: parseDescription(body.description),
    capacity: parseCapacity(body.capacity),
    allowedDomain: parseAllowedDomain(body.allowedDomain),
    requireApproval:
      body.requireApproval === undefined
        ? false
        : parseBoolean(body.requireApproval, 'requireApproval'),
    allowPlusOne:
      body.allowPlusOne === undefined
        ? false
        : parseBoolean(body.allowPlusOne, 'allowPlusOne'),
  };
}

function parseListUpdate(body) {
  requireObject(body);
  const updates = {};
  if (Object.hasOwn(body, 'title')) {
    updates.title = parseTitle(body.title);
  }
  if (Object.hasOwn(body, 'description')) {
    updates.description = parseDescription(body.description);
  }
  if (Object.hasOwn(body, 'capacity')) {
    updates.capacity = parseCapacity(body.capacity);
  }
  if (Object.hasOwn(body, 'allowedDomain')) {
    updates.allowedDomain = parseAllowedDomain(body.allowedDomain);
  }
  if (Object.hasOwn(body, 'requireApproval')) {
    updates.requireApproval = parseBoolean(body.requireApproval, 'requireApproval');
  }
  if (Object.hasOwn(body, 'allowPlusOne')) {
    updates.allowPlusOne = parseBoolean(body.allowPlusOne, 'allowPlusOne');
  }
  if (Object.hasOwn(body, 'isLocked')) {
    updates.isLocked = parseBoolean(body.isLocked, 'isLocked');
  }
  if (Object.keys(updates).length === 0) {
    throw new AppError(400, 'No valid fields provided to update');
  }
  return updates;
}

function parseEntryUpdate(body) {
  requireObject(body);
  const updates = {};
  if (Object.hasOwn(body, 'displayName')) {
    updates.displayName = parseDisplayName(body.displayName);
  }
  if (Object.hasOwn(body, 'guestName')) {
    updates.guestName = parseOptionalText(body.guestName, 'Guest name', 50);
  }
  if (Object.hasOwn(body, 'note')) {
    updates.note = parseOptionalText(body.note, 'Note', 30);
  }
  if (Object.keys(updates).length === 0) {
    throw new AppError(400, 'No valid fields provided to update');
  }
  return updates;
}

// Auth routes
router.post('/auth/google', async (req, res) => {
  requireObject(req.body);
  const { credential } = req.body;
  if (typeof credential !== 'string' || credential.trim() === '') {
    throw new AppError(400, 'Google credential is required');
  }
  const user = await verifyGoogleCredential(credential.trim());
  setSessionCookie(res, user.id);
  res.json({ user });
});

router.post('/auth/dev-login', (req, res) => {
  if (!isDevAuthEnabled()) {
    return res.status(404).json({ error: 'Not found' });
  }
  requireObject(req.body);
  const user = devLogin(req.body.email, req.body.name);
  setSessionCookie(res, user.id);
  return res.json({ user });
});

router.get('/auth/me', (req, res) => {
  res.json({
    user: req.user || null,
    devAuthEnabled: isDevAuthEnabled(),
    googleClientId: getGoogleClientId(),
  });
});

router.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// List routes
router.get('/lists/mine', requireAuth, (req, res) => {
  res.json(getMyLists(req.user.id));
});

router.post('/lists', requireAuth, (req, res) => {
  const input = parseListCreate(req.body);
  const { list } = createList(req.user, input);
  res.status(201).json({ list });
});

router.get('/lists/:slug', requireAuth, (req, res) => {
  res.json(getListDetail(req.params.slug, req.user));
});

router.patch('/lists/:slug', requireAuth, (req, res) => {
  const updates = parseListUpdate(req.body);
  const { list, version, promotedUserIds } = updateList(req.params.slug, req.user, updates);
  broadcast(req.params.slug, { type: 'list_updated', version, promotedUserIds });
  res.json({ list });
});

// Entry routes
router.post('/lists/:slug/entries', requireAuth, (req, res) => {
  requireObject(req.body);
  const input = {
    displayName: parseDisplayName(req.body.displayName),
    guestName: parseOptionalText(req.body.guestName, 'Guest name', 50),
    note: parseOptionalText(req.body.note, 'Note', 30),
  };
  const idempotencyKey = parseIdempotencyKey(req);
  const { entry, replayed, version, promotedUserIds } = joinList(
    req.params.slug,
    req.user,
    input,
    idempotencyKey
  );
  if (!replayed) {
    broadcast(req.params.slug, { type: 'list_updated', version, promotedUserIds });
  }
  res.status(replayed ? 200 : 201).json({ entry, replayed });
});

router.patch('/lists/:slug/entries/:id', requireAuth, (req, res) => {
  const updates = parseEntryUpdate(req.body);
  const { entry, version, promotedUserIds } = updateEntry(
    req.params.slug,
    req.params.id,
    req.user,
    updates
  );
  broadcast(req.params.slug, { type: 'list_updated', version, promotedUserIds });
  res.json({ entry });
});

router.delete('/lists/:slug/entries/:id', requireAuth, (req, res) => {
  const { deletedId, version, promotedUserIds } = deleteEntry(
    req.params.slug,
    req.params.id,
    req.user
  );
  broadcast(req.params.slug, { type: 'list_updated', version, promotedUserIds });
  res.json({ ok: true, deletedId });
});

router.post('/lists/:slug/entries/:id/review', requireAuth, (req, res) => {
  requireObject(req.body);
  const decision = parseDecision(req.body.decision);
  const { entry, version, promotedUserIds } = reviewEntry(
    req.params.slug,
    req.params.id,
    req.user,
    decision
  );
  broadcast(req.params.slug, { type: 'list_updated', version, promotedUserIds });
  res.json({ entry });
});

// Real-time SSE stream
router.get('/lists/:slug/events', requireAuth, (req, res) => {
  getListDetail(req.params.slug, req.user);
  subscribe(req.params.slug, req, res);
});

// Exports
router.get('/lists/:slug/export', requireAuth, (req, res) => {
  const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';
  if (!EXPORT_FORMATS.has(format)) {
    throw new AppError(400, "Invalid export format. Use 'whatsapp', 'csv', or 'pdf'");
  }

  const exportData = getListForExport(req.params.slug, req.user);
  const joinUrl = `${req.protocol}://${req.get('host')}/l/${encodeURIComponent(req.params.slug)}`;

  if (format === 'whatsapp') {
    return res.type('text/plain; charset=utf-8').send(formatWhatsAppText(exportData, joinUrl));
  }

  if (format === 'csv') {
    const safeName = sanitizeFilename(exportData.list.title);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
    return res.send(buildCsv(exportData));
  }

  return streamPdf(exportData, res, joinUrl);
});

export default router;
