import crypto from 'node:crypto';
import { customAlphabet } from 'nanoid';
import { query, withTx } from './db.js';

const generateSlug = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 10);

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function normalizeDomain(domain) {
  if (typeof domain !== 'string') return null;
  const cleaned = domain.trim().replace(/^@+/, '').trim().toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

const cleanText = (v) => (v === null || v === undefined ? null : String(v).trim() || null);

function isDomainAllowed(allowedDomain, email) {
  if (!allowedDomain) return true;
  if (typeof email !== 'string') return false;
  const at = email.lastIndexOf('@');
  return at !== -1 && email.slice(at + 1).trim().toLowerCase() === allowedDomain;
}

async function getList(slug, tx) {
  const res = await query(
    'SELECT l.*, u.name AS organizer_name FROM lists l JOIN users u ON u.id = l.organizer_id WHERE l.slug = ?',
    [slug],
    tx
  );
  if (!res.rows[0]) throw new AppError(404, 'List not found');
  return res.rows[0];
}

async function getCounts(listId, tx) {
  const res = await query(
    `SELECT COALESCE(SUM(CASE WHEN status = 'confirmed' THEN party_size ELSE 0 END), 0) AS confirmed_count,
            COALESCE(SUM(CASE WHEN status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlist_count,
            COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count
     FROM entries WHERE list_id = ?`,
    [listId],
    tx
  );
  const r = res.rows[0];
  return { confirmedCount: Number(r.confirmed_count), waitlistCount: Number(r.waitlist_count), pendingCount: Number(r.pending_count) };
}

async function getRemainingSlots(list, tx) {
  if (list.capacity === null || list.capacity === undefined) return Infinity;
  const res = await query("SELECT COALESCE(SUM(party_size), 0) AS total FROM entries WHERE list_id = ? AND status = 'confirmed'", [list.id], tx);
  return Math.max(0, Number(list.capacity) - Number(res.rows[0].total));
}

async function bumpVersion(listId, tx) {
  await query('UPDATE lists SET version = version + 1 WHERE id = ?', [listId], tx);
  const res = await query('SELECT version FROM lists WHERE id = ?', [listId], tx);
  return Number(res.rows[0].version);
}

async function getWaitlistPosition(listId, entry, tx) {
  if (!entry || entry.status !== 'waitlisted') return null;
  const res = await query(
    `SELECT COUNT(*) AS ahead FROM entries
     WHERE list_id = ? AND status = 'waitlisted'
       AND (queue_time < ? OR (queue_time = ? AND id < ?))`,
    [listId, entry.queue_time, entry.queue_time, entry.id],
    tx
  );
  return Number(res.rows[0].ahead) + 1;
}

async function fetchEntry(where, args, tx) {
  const res = await query(`SELECT e.*, u.email FROM entries e JOIN users u ON u.id = e.user_id WHERE ${where}`, args, tx);
  return res.rows[0] ?? null;
}

const fetchEntryById = (entryId, listId, tx) => fetchEntry('e.id = ? AND e.list_id = ?', [entryId, listId], tx);

function formatEntry(row, { isOrganizer, currentUserId, waitlistPosition = null }) {
  const entry = {
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    guestName: row.guest_name ?? null,
    partySize: Number(row.party_size),
    note: row.note ?? null,
    status: row.status,
    queueTime: Number(row.queue_time),
    waitlistPosition,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    isMine: row.user_id === currentUserId,
  };
  if (isOrganizer) entry.email = row.email;
  return entry;
}

async function formatEntryResult(row, listId, userId, isOrganizer, tx) {
  return formatEntry(row, { isOrganizer, currentUserId: userId, waitlistPosition: await getWaitlistPosition(listId, row, tx) });
}

function formatList(list, user, counts, includeDomainAllowed = true) {
  const isOrganizer = list.organizer_id === user.id;
  const out = {
    id: list.id,
    slug: list.slug,
    title: list.title,
    description: list.description ?? null,
    capacity: list.capacity ?? null,
    allowedDomain: list.allowed_domain ?? null,
    requireApproval: Boolean(list.require_approval),
    allowPlusOne: Boolean(list.allow_plus_one),
    isLocked: Boolean(list.is_locked),
    version: Number(list.version),
    createdAt: Number(list.created_at),
    organizerName: list.organizer_name,
    isOrganizer,
    confirmedCount: counts.confirmedCount,
    waitlistCount: counts.waitlistCount,
    pendingCount: isOrganizer ? counts.pendingCount : 0,
  };
  if (includeDomainAllowed) out.domainAllowed = isDomainAllowed(list.allowed_domain, user.email);
  return out;
}

async function promoteEligibleWaitlist(listId, tx) {
  const list = (await query('SELECT id, capacity FROM lists WHERE id = ?', [listId], tx)).rows[0];
  if (!list) return;
  let remaining = await getRemainingSlots(list, tx);
  if (remaining <= 0) return;

  // Same-ms ties break uniformly via random 32-hex entry IDs; matching ORDER BY aligns display and promotion.
  const rows = (
    await query("SELECT id, party_size FROM entries WHERE list_id = ? AND status = 'waitlisted' ORDER BY queue_time ASC, id ASC", [listId], tx)
  ).rows;
  const now = Date.now();
  for (const row of rows) {
    const size = Number(row.party_size);
    if (size <= remaining) {
      await query("UPDATE entries SET status = 'confirmed', updated_at = ? WHERE id = ?", [now, row.id], tx);
      remaining -= size;
    }
    if (remaining <= 0) break;
  }
}

async function createUniqueSlug(tx) {
  for (let i = 0; i < 5; i++) {
    const slug = generateSlug();
    if (!(await query('SELECT 1 FROM lists WHERE slug = ?', [slug], tx)).rows[0]) return slug;
  }
  throw new AppError(500, 'Could not generate a unique list slug');
}

export async function createList(user, input) {
  return withTx(async (tx) => {
    const slug = await createUniqueSlug(tx);
    await query(
      `INSERT INTO lists (id, slug, organizer_id, title, description, capacity, allowed_domain, require_approval, allow_plus_one, is_locked, version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      [
        crypto.randomUUID(), slug, user.id, String(input.title ?? '').trim(), cleanText(input.description),
        input.capacity ?? null, normalizeDomain(input.allowedDomain),
        input.requireApproval ? 1 : 0, input.allowPlusOne ? 1 : 0, Date.now(),
      ],
      tx
    );
    const listRow = await getList(slug, tx);
    return { list: formatList(listRow, user, await getCounts(listRow.id, tx)), version: 1 };
  });
}

export async function getMyLists(userId) {
  const countsJoin = `LEFT JOIN (
    SELECT list_id,
      COALESCE(SUM(CASE WHEN status = 'confirmed' THEN party_size ELSE 0 END), 0) AS confirmed_count,
      COALESCE(SUM(CASE WHEN status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlist_count,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count
    FROM entries GROUP BY list_id
  ) c ON c.list_id = l.id`;
  const [createdRes, joinedRes] = await Promise.all([
    query(
      `SELECT l.*, u.name AS organizer_name, COALESCE(c.confirmed_count, 0) AS confirmed_count,
         COALESCE(c.waitlist_count, 0) AS waitlist_count, COALESCE(c.pending_count, 0) AS pending_count
       FROM lists l JOIN users u ON u.id = l.organizer_id ${countsJoin}
       WHERE l.organizer_id = ? ORDER BY l.created_at DESC, l.id DESC`,
      [userId]
    ),
    query(
      `SELECT l.*, u.name AS organizer_name, COALESCE(c.confirmed_count, 0) AS confirmed_count,
         COALESCE(c.waitlist_count, 0) AS waitlist_count, COALESCE(c.pending_count, 0) AS pending_count,
         e.id AS entry_id, e.status AS entry_status, e.party_size AS entry_party_size,
         e.display_name AS entry_display_name, e.guest_name AS entry_guest_name, e.note AS entry_note,
         CASE WHEN e.status = 'waitlisted' THEN (
           SELECT COUNT(*) + 1 FROM entries e2 WHERE e2.list_id = e.list_id AND e2.status = 'waitlisted'
             AND (e2.queue_time < e.queue_time OR (e2.queue_time = e.queue_time AND e2.id < e.id))
         ) ELSE NULL END AS waitlist_position
       FROM entries e JOIN lists l ON l.id = e.list_id JOIN users u ON u.id = l.organizer_id ${countsJoin}
       WHERE e.user_id = ? ORDER BY e.updated_at DESC, l.created_at DESC`,
      [userId]
    ),
  ]);
  const mapRow = (r) =>
    formatList(r, { id: userId, email: '' }, {
      confirmedCount: Number(r.confirmed_count),
      waitlistCount: Number(r.waitlist_count),
      pendingCount: Number(r.pending_count),
    }, false);
  return {
    created: createdRes.rows.map(mapRow),
    joined: joinedRes.rows.map((r) => ({
      ...mapRow(r),
      myEntry: {
        id: r.entry_id, status: r.entry_status, partySize: Number(r.entry_party_size),
        displayName: r.entry_display_name, guestName: r.entry_guest_name ?? null, note: r.entry_note ?? null,
        waitlistPosition: r.waitlist_position === null ? null : Number(r.waitlist_position),
      },
    })),
  };
}

export async function getListDetail(slug, user) {
  const listRow = await getList(slug);
  const isOrganizer = listRow.organizer_id === user.id;
  const rows = (
    await query('SELECT e.*, u.email FROM entries e JOIN users u ON u.id = e.user_id WHERE e.list_id = ? ORDER BY e.queue_time ASC, e.id ASC', [listRow.id])
  ).rows;
  const confirmed = [], waitlisted = [], pending = [];
  let confirmedCount = 0, myEntry = null;
  for (const row of rows) {
    const entry = formatEntry(row, { isOrganizer, currentUserId: user.id, waitlistPosition: row.status === 'waitlisted' ? waitlisted.length + 1 : null });
    if (row.status === 'confirmed') (confirmed.push(entry), confirmedCount += Number(row.party_size));
    else if (row.status === 'waitlisted') waitlisted.push(entry);
    else if (row.status === 'pending' && isOrganizer) pending.push(entry);
    if (row.user_id === user.id) myEntry = entry;
  }
  return {
    list: formatList(listRow, user, { confirmedCount, waitlistCount: waitlisted.length, pendingCount: isOrganizer ? pending.length : 0 }),
    confirmed, waitlisted, pending, myEntry,
  };
}

export async function updateList(slug, user, updates) {
  return withTx(async (tx) => {
    const list = await getList(slug, tx);
    if (list.organizer_id !== user.id) throw new AppError(403, 'Only the organizer can update this list');
    const pick = (k, fallback, fn = (v) => v) => (Object.hasOwn(updates, k) && updates[k] !== undefined ? fn(updates[k]) : fallback);
    const capacity = pick('capacity', list.capacity, (v) => v ?? null);
    const increased = (capacity === null && list.capacity !== null) || (capacity !== null && list.capacity !== null && capacity > Number(list.capacity));
    await query(
      `UPDATE lists SET title = ?, description = ?, capacity = ?, allowed_domain = ?,
         require_approval = ?, allow_plus_one = ?, is_locked = ?, version = version + 1 WHERE id = ?`,
      [
        pick('title', list.title, (v) => String(v).trim()), pick('description', list.description, cleanText), capacity,
        pick('allowedDomain', list.allowed_domain, normalizeDomain), pick('requireApproval', list.require_approval, (v) => (v ? 1 : 0)),
        pick('allowPlusOne', list.allow_plus_one, (v) => (v ? 1 : 0)), pick('isLocked', list.is_locked, (v) => (v ? 1 : 0)), list.id,
      ],
      tx
    );
    if (increased) await promoteEligibleWaitlist(list.id, tx);
    const updated = await getList(slug, tx);
    return { list: formatList(updated, user, await getCounts(updated.id, tx)), version: Number(updated.version) };
  });
}

export async function joinList(slug, user, input, idempotencyKey) {
  return withTx(async (tx) => {
    const list = await getList(slug, tx);
    const isOrganizer = list.organizer_id === user.id;
    const cleanKey = cleanText(idempotencyKey);
    const existing = await fetchEntry('e.list_id = ? AND e.user_id = ?', [list.id, user.id], tx);
    if (existing) {
      if (cleanKey && existing.idempotency_key === cleanKey) {
        return { entry: await formatEntryResult(existing, list.id, user.id, isOrganizer, tx), replayed: true, version: Number(list.version) };
      }
      throw new AppError(409, 'You have already joined this list');
    }
    if (list.is_locked && !isOrganizer) throw new AppError(403, 'This list is locked');
    if (list.allowed_domain && !isDomainAllowed(list.allowed_domain, user.email)) {
      throw new AppError(403, `Only @${list.allowed_domain} accounts can join this list`);
    }
    const guestName = cleanText(input.guestName);
    if (guestName && !list.allow_plus_one) throw new AppError(400, '+1 guests are not allowed on this list');
    const partySize = guestName ? 2 : 1;
    const status = list.require_approval && !isOrganizer ? 'pending' : partySize <= (await getRemainingSlots(list, tx)) ? 'confirmed' : 'waitlisted';
    // Write tx serializes same-ms contenders; random 32-hex id gives unbiased tie-breaking.
    const entryId = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    await query(
      `INSERT INTO entries (id, list_id, user_id, display_name, guest_name, party_size, note, status, queue_time, idempotency_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [entryId, list.id, user.id, String(input.displayName ?? '').trim(), guestName, partySize, cleanText(input.note), status, now, cleanKey, now, now],
      tx
    );
    const version = await bumpVersion(list.id, tx);
    return { entry: await formatEntryResult(await fetchEntryById(entryId, list.id, tx), list.id, user.id, isOrganizer, tx), replayed: false, version };
  });
}

export async function updateEntry(slug, entryId, user, updates) {
  return withTx(async (tx) => {
    const list = await getList(slug, tx);
    const isOrganizer = list.organizer_id === user.id;
    const entry = await fetchEntryById(entryId, list.id, tx);
    if (!entry) throw new AppError(404, 'Entry not found');
    if (entry.user_id !== user.id) throw new AppError(403, 'You can only edit your own entry');
    if (list.is_locked && !isOrganizer) throw new AppError(403, 'This list is locked');
    if (entry.status === 'rejected') throw new AppError(409, 'Rejected entries cannot be edited');
    const pick = (k, fallback, fn = (v) => v) => (Object.hasOwn(updates, k) && updates[k] !== undefined ? fn(updates[k]) : fallback);
    const guestName = pick('guestName', entry.guest_name, cleanText);
    if (guestName && guestName !== entry.guest_name && !list.allow_plus_one) {
      throw new AppError(400, '+1 guests are not allowed on this list');
    }
    const newSize = guestName ? 2 : 1;
    const oldSize = Number(entry.party_size);
    if (entry.status === 'confirmed' && newSize > oldSize && (await getRemainingSlots(list, tx)) < 1) {
      throw new AppError(409, 'No free spot available to add a +1 guest');
    }
    await query(
      'UPDATE entries SET display_name = ?, guest_name = ?, party_size = ?, note = ?, updated_at = ? WHERE id = ?',
      [pick('displayName', entry.display_name, (v) => String(v).trim()), guestName, newSize, pick('note', entry.note, cleanText), Date.now(), entry.id],
      tx
    );
    if ((entry.status === 'confirmed' || entry.status === 'waitlisted') && newSize < oldSize) {
      await promoteEligibleWaitlist(list.id, tx);
    }
    const version = await bumpVersion(list.id, tx);
    return { entry: await formatEntryResult(await fetchEntryById(entry.id, list.id, tx), list.id, user.id, isOrganizer, tx), version };
  });
}

export async function deleteEntry(slug, entryId, user) {
  return withTx(async (tx) => {
    const list = await getList(slug, tx);
    const isOrganizer = list.organizer_id === user.id;
    const entry = await fetchEntryById(entryId, list.id, tx);
    if (!entry) throw new AppError(404, 'Entry not found');
    if (entry.user_id !== user.id && !isOrganizer) throw new AppError(403, 'You are not allowed to remove this entry');
    if (list.is_locked && !isOrganizer) throw new AppError(403, 'This list is locked');
    await query('DELETE FROM entries WHERE id = ?', [entry.id], tx);
    if (entry.status === 'confirmed') await promoteEligibleWaitlist(list.id, tx);
    return { deletedId: entryId, version: await bumpVersion(list.id, tx) };
  });
}

export async function reviewEntry(slug, entryId, user, decision) {
  return withTx(async (tx) => {
    const list = await getList(slug, tx);
    if (list.organizer_id !== user.id) throw new AppError(403, 'Only the organizer can review entries');
    const entry = await fetchEntryById(entryId, list.id, tx);
    if (!entry) throw new AppError(404, 'Entry not found');
    if (entry.status !== 'pending') throw new AppError(409, 'Only pending entries can be reviewed');
    if (decision !== 'approve' && decision !== 'reject') throw new AppError(400, "Decision must be 'approve' or 'reject'");
    const nextStatus = decision === 'reject' ? 'rejected' : Number(entry.party_size) <= (await getRemainingSlots(list, tx)) ? 'confirmed' : 'waitlisted';
    await query('UPDATE entries SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, Date.now(), entry.id], tx);
    const version = await bumpVersion(list.id, tx);
    return { entry: await formatEntryResult(await fetchEntryById(entry.id, list.id, tx), list.id, user.id, true, tx), version };
  });
}

export async function getListForExport(slug, user) {
  const detail = await getListDetail(slug, user);
  if (!detail.list.isOrganizer) throw new AppError(403, 'Only the organizer can export this list');
  return { list: detail.list, confirmed: detail.confirmed, waitlisted: detail.waitlisted, pending: detail.pending };
}
