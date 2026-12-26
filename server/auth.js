import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { db } from './db.js';

const SESSION_COOKIE = 'ls_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const findUserById = db.prepare(
  'SELECT id, email, name, avatar_url FROM users WHERE id = ?'
);
const findUserByGoogleSub = db.prepare(
  'SELECT id, google_sub, email, name, avatar_url FROM users WHERE google_sub = ?'
);
const findUserByEmail = db.prepare(
  'SELECT id, google_sub, email, name, avatar_url FROM users WHERE email = ?'
);
const insertUser = db.prepare(
  'INSERT INTO users (id, google_sub, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)'
);
const updateUserById = db.prepare(
  'UPDATE users SET email = ?, name = ?, avatar_url = ? WHERE id = ?'
);

let cachedClientId = null;
let cachedOAuthClient = null;

function createAuthError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error('SESSION_SECRET is missing');
  }
  return secret;
}

function getOAuthClient(clientId) {
  if (!cachedOAuthClient || cachedClientId !== clientId) {
    cachedClientId = clientId;
    cachedOAuthClient = new OAuth2Client(clientId);
  }
  return cachedOAuthClient;
}

function toPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url ?? null,
  };
}

function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  };
}

function signToken(userId) {
  const payload = {
    uid: userId,
    exp: Date.now() + SESSION_MAX_AGE_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!payload || typeof payload.uid !== 'string' || !payload.uid) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;

  return payload.uid;
}

const upsertGoogleUser = db.transaction((sub, email, name, avatarUrl) => {
  const bySub = findUserByGoogleSub.get(sub);
  const byEmail = findUserByEmail.get(email);

  if (bySub) {
    if (byEmail && byEmail.id !== bySub.id) {
      throw createAuthError(409, 'Email is already associated with another account');
    }
    updateUserById.run(email, name, avatarUrl, bySub.id);
    return toPublicUser({ id: bySub.id, email, name, avatar_url: avatarUrl });
  }

  if (byEmail) {
    if (byEmail.google_sub.startsWith('dev:')) {
      throw createAuthError(409, 'Email already exists as a local dev account');
    }
    throw createAuthError(409, 'Email is already associated with another account');
  }

  const id = crypto.randomUUID();
  insertUser.run(id, sub, email, name, avatarUrl, Date.now());
  return { id, email, name, avatarUrl };
}).immediate;

const upsertDevUser = db.transaction((googleSub, email, name) => {
  const byEmail = findUserByEmail.get(email);
  if (byEmail) {
    if (!byEmail.google_sub.startsWith('dev:') || byEmail.google_sub !== googleSub) {
      throw createAuthError(409, 'Email belongs to an existing account');
    }
    updateUserById.run(email, name, byEmail.avatar_url ?? null, byEmail.id);
    return toPublicUser({
      id: byEmail.id,
      email,
      name,
      avatar_url: byEmail.avatar_url ?? null,
    });
  }

  const bySub = findUserByGoogleSub.get(googleSub);
  if (bySub) {
    updateUserById.run(email, name, bySub.avatar_url ?? null, bySub.id);
    return toPublicUser({
      id: bySub.id,
      email,
      name,
      avatar_url: bySub.avatar_url ?? null,
    });
  }

  const id = crypto.randomUUID();
  insertUser.run(id, googleSub, email, name, null, Date.now());
  return { id, email, name, avatarUrl: null };
}).immediate;

export function validateAuthConfig() {
  const secret = getSessionSecret();
  if (process.env.NODE_ENV === 'production' && secret.trim().length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters in production');
  }
}

export function isDevAuthEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.DEV_AUTH_BYPASS === 'true';
}

export function getGoogleClientId() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  return clientId || null;
}

export function setSessionCookie(res, userId) {
  res.cookie(SESSION_COOKIE, signToken(userId), getCookieOptions());
}

export function clearSessionCookie(res) {
  const { maxAge: _maxAge, ...clearOptions } = getCookieOptions();
  res.clearCookie(SESSION_COOKIE, clearOptions);
}

export function attachUser(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) {
    req.user = null;
    return next();
  }

  const userId = verifyToken(token);
  if (!userId) {
    req.user = null;
    return next();
  }

  const row = findUserById.get(userId);
  req.user = row ? toPublicUser(row) : null;
  return next();
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  return next();
}

export async function verifyGoogleCredential(credential) {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw createAuthError(503, 'Google Sign-In is not configured');
  }
  if (typeof credential !== 'string' || !credential.trim()) {
    throw createAuthError(400, 'Google credential is required');
  }

  let ticket;
  try {
    ticket = await getOAuthClient(clientId).verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
  } catch {
    throw createAuthError(401, 'Invalid Google credential');
  }

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
    throw createAuthError(401, 'Google account email must be verified');
  }

  const email = payload.email.trim().toLowerCase();
  const name = (payload.name || '').trim() || email.split('@')[0];
  const avatarUrl = payload.picture || null;

  return upsertGoogleUser(payload.sub, email, name, avatarUrl);
}

export function devLogin(email, name) {
  if (!isDevAuthEnabled()) {
    throw createAuthError(404, 'Not found');
  }

  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_PATTERN.test(normalizedEmail)) {
    throw createAuthError(400, 'Valid email is required');
  }

  const trimmedName = typeof name === 'string' ? name.trim() : '';
  const finalName = (trimmedName || normalizedEmail.split('@')[0]).slice(0, 80);
  const googleSub = `dev:${normalizedEmail}`;

  return upsertDevUser(googleSub, normalizedEmail, finalName);
}
