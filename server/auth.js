import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { query, withTx } from './db.js';

const SESSION_COOKIE = 'ls_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let cachedClientId = null;
let cachedOAuthClient = null;

const authError = (status, message, expose = false) =>
  Object.assign(new Error(message), { status, ...(expose ? { expose: true } : {}) });

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.trim().length === 0) throw authError(500, 'SESSION_SECRET is missing', true);
  return secret;
}

function getOAuthClient(clientId) {
  if (!cachedOAuthClient || cachedClientId !== clientId) {
    cachedClientId = clientId;
    cachedOAuthClient = new OAuth2Client(clientId);
  }
  return cachedOAuthClient;
}

const toPublicUser = (row) => ({ id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url ?? null });
const getCookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_MAX_AGE_MS,
});
const signHmac = (payload) => crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');

function signToken(userId) {
  const encoded = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_MAX_AGE_MS })).toString('base64url');
  return `${encoded}.${signHmac(encoded)}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = Buffer.from(signHmac(parts[0]), 'utf8');
  const provided = Buffer.from(parts[1], 'utf8');
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (typeof payload?.uid !== 'string' || !payload.uid) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    return payload.uid;
  } catch {
    return null;
  }
}

async function findBy(col, val, tx) {
  const res = await query(`SELECT id, google_sub, email, name, avatar_url FROM users WHERE ${col} = ?`, [val], tx);
  return res.rows[0] ?? null;
}

async function saveUser(tx, id, email, name, avatarUrl) {
  await query('UPDATE users SET email = ?, name = ?, avatar_url = ? WHERE id = ?', [email, name, avatarUrl, id], tx);
  return toPublicUser({ id, email, name, avatar_url: avatarUrl });
}

async function insertUser(tx, sub, email, name, avatarUrl) {
  const id = crypto.randomUUID();
  await query(
    'INSERT INTO users (id, google_sub, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, sub, email, name, avatarUrl, Date.now()],
    tx
  );
  return { id, email, name, avatarUrl: avatarUrl ?? null };
}

export function validateAuthConfig() {
  const secret = getSessionSecret();
  if (process.env.NODE_ENV === 'production' && secret.trim().length < 32) {
    throw authError(500, 'SESSION_SECRET must be at least 32 characters in production', true);
  }
}

export const isDevAuthEnabled = () => process.env.NODE_ENV !== 'production' && process.env.DEV_AUTH_BYPASS === 'true';
export const getGoogleClientId = () => process.env.GOOGLE_CLIENT_ID?.trim() || null;
export const setSessionCookie = (res, userId) => res.cookie(SESSION_COOKIE, signToken(userId), getCookieOptions());
export const clearSessionCookie = (res) => {
  const { maxAge: _maxAge, ...opts } = getCookieOptions();
  res.clearCookie(SESSION_COOKIE, opts);
};

export async function attachUser(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return (req.user = null), next();
  try {
    const userId = verifyToken(token);
    if (!userId) return (req.user = null), next();
    const res = await query('SELECT id, email, name, avatar_url FROM users WHERE id = ?', [userId]);
    req.user = res.rows[0] ? toPublicUser(res.rows[0]) : null;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAuth(req, res, next) {
  return req.user ? next() : res.status(401).json({ error: 'Authentication required' });
}

export async function verifyGoogleCredential(credential) {
  const clientId = getGoogleClientId();
  if (!clientId) throw authError(503, 'Google Sign-In is not configured');
  if (typeof credential !== 'string' || !credential.trim()) throw authError(400, 'Google credential is required');

  let ticket;
  try {
    ticket = await getOAuthClient(clientId).verifyIdToken({ idToken: credential, audience: clientId });
  } catch {
    throw authError(401, 'Invalid Google credential');
  }
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw authError(401, 'Google account email must be verified');
  }
  const email = payload.email.trim().toLowerCase();
  const name = (payload.name || '').trim() || email.split('@')[0];
  const avatarUrl = payload.picture || null;

  return withTx(async (tx) => {
    // Run sequentially: overlapping queries inside one libSQL/Hrana transaction race on the stream baton.
    const bySub = await findBy('google_sub', payload.sub, tx);
    const byEmail = await findBy('email', email, tx);
    if (bySub) {
      if (byEmail && byEmail.id !== bySub.id) throw authError(409, 'Email is already associated with another account');
      return saveUser(tx, bySub.id, email, name, avatarUrl);
    }
    if (byEmail) {
      throw authError(409, byEmail.google_sub.startsWith('dev:') ? 'Email already exists as a local dev account' : 'Email is already associated with another account');
    }
    return insertUser(tx, payload.sub, email, name, avatarUrl);
  });
}

export async function devLogin(email, name) {
  if (!isDevAuthEnabled()) throw authError(404, 'Not found');
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized || normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw authError(400, 'Valid email is required');
  }
  const finalName = ((typeof name === 'string' ? name.trim() : '') || normalized.split('@')[0]).slice(0, 80);
  const sub = `dev:${normalized}`;

  return withTx(async (tx) => {
    const byEmail = await findBy('email', normalized, tx);
    if (byEmail) {
      if (!byEmail.google_sub.startsWith('dev:') || byEmail.google_sub !== sub) {
        throw authError(409, 'Email belongs to an existing account');
      }
      return saveUser(tx, byEmail.id, normalized, finalName, byEmail.avatar_url ?? null);
    }
    const bySub = await findBy('google_sub', sub, tx);
    if (bySub) return saveUser(tx, bySub.id, normalized, finalName, bySub.avatar_url ?? null);
    return insertUser(tx, sub, normalized, finalName, null);
  });
}
