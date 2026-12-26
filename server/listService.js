import crypto from 'node:crypto';
import { customAlphabet } from 'nanoid';
import { db } from './db.js';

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

function cleanOptionalText(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getEmailDomain(email) {
  if (typeof email !== 'string') return '';
  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) return '';
  return email.slice(atIndex + 1).trim().toLowerCase();
}

function isDomainAllowed(allowedDomain, email) {
  if (!allowedDomain) return true;
  return getEmailDomain(email) === allowedDomain;
}

function getListBySlugOrThrow(slug) {
  const list = db
    .prepare(
      `SELECT l.*, u.name AS organizer_name
       FROM lists l
       JOIN users u ON u.id = l.organizer_id
       WHERE l.slug = ?`
    )
    .get(slug);
  if (!list) {
    throw new AppError(404, 'List not found');
  }
  return list;
}

function getCounts(listId) {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'confirmed' THEN party_size ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlist_count,
         COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count
       FROM entries
       WHERE list_id = ?`
    )
    .get(listId);
  return {
    confirmedCount: row.confirmed_count,
    waitlistCount: row.waitlist_count,
    pendingCount: row.pending_count,
  };
}

function getConfirmedHeadcount(listId) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(party_size), 0) AS total
       FROM entries
       WHERE list_id = ? AND status = 'confirmed'`
    )
    .get(listId);
  return row.total;
}

function getRemainingSlots(list) {
  if (list.capacity === null || list.capacity === undefined) {
    return Infinity;
  }
  return Math.max(0, list.capacity - getConfirmedHeadcount(list.id));
}

function bumpListVersion(listId) {
  db.prepare('UPDATE lists SET version = version + 1 WHERE id = ?').run(listId);
  return db.prepare('SELECT version FROM lists WHERE id = ?').get(listId).version;
}

function getWaitlistPosition(listId, entry) {
  if (!entry || entry.status !== 'waitlisted') return null;
  const row = db
    .prepare(
      `SELECT COUNT(*) AS ahead
       FROM entries
       WHERE list_id = ?
         AND status = 'waitlisted'
         AND (queue_time < ? OR (queue_time = ? AND id < ?))`
    )
    .get(listId, entry.queue_time, entry.queue_time, entry.id);
  return row.ahead + 1;
}

function formatEntry(row, { isOrganizer, currentUserId, waitlistPosition = null }) {
  const entry = {
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    guestName: row.guest_name ?? null,
    partySize: row.party_size,
    note: row.note ?? null,
    status: row.status,
    queueTime: row.queue_time,
    waitlistPosition,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isMine: row.user_id === currentUserId,
  };
  if (isOrganizer) {
    entry.email = row.email;
  }
  return entry;
}

function formatListSummary(list, user, counts) {
  const isOrganizer = list.organizer_id === user.id;
  return {
    id: list.id,
    slug: list.slug,
    title: list.title,
    description: list.description ?? null,
    capacity: list.capacity ?? null,
    allowedDomain: list.allowed_domain ?? null,
    requireApproval: Boolean(list.require_approval),
    allowPlusOne: Boolean(list.allow_plus_one),
    isLocked: Boolean(list.is_locked),
    version: list.version,
    createdAt: list.created_at,
    organizerName: list.organizer_name,
    isOrganizer,
    confirmedCount: counts.confirmedCount,
    waitlistCount: counts.waitlistCount,
    pendingCount: isOrganizer ? counts.pendingCount : 0,
    domainAllowed: isDomainAllowed(list.allowed_domain, user.email),
  };
}

function buildListSummary(list, user) {
  return formatListSummary(list, user, getCounts(list.id));
}

function fetchEntryWithEmail(entryId, listId) {
  return db
    .prepare(
      `SELECT e.*, u.email
       FROM entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.id = ? AND e.list_id = ?`
    )
    .get(entryId, listId);
}

function promoteEligibleWaitlist(listId) {
  const list = db
    .prepare('SELECT id, capacity FROM lists WHERE id = ?')
    .get(listId);
  if (!list) return [];

  let remaining = getRemainingSlots(list);
  if (remaining <= 0) return [];

  // Same-ms waitlist ties break randomly via uniform random hex entry ids;
  // matching ORDER BY queue_time ASC, id ASC keeps promotion and display order identical.
  const waitlisted = db
    .prepare(
      `SELECT id, user_id, party_size
       FROM entries
       WHERE list_id = ? AND status = 'waitlisted'
       ORDER BY queue_time ASC, id ASC`
    )
    .all(listId);

  const promoteStmt = db.prepare(
    `UPDATE entries
     SET status = 'confirmed', updated_at = ?
     WHERE id = ?`
  );
  const now = Date.now();
  const promotedUserIds = [];

  for (const entry of waitlisted) {
    if (entry.party_size <= remaining) {
      promoteStmt.run(now, entry.id);
      remaining -= entry.party_size;
      promotedUserIds.push(entry.user_id);
    }
    if (remaining <= 0) break;
  }

  return promotedUserIds;
}

function createUniqueSlug() {
  for (let i = 0; i < 5; i++) {
    const slug = generateSlug();
    const exists = db.prepare('SELECT 1 FROM lists WHERE slug = ?').get(slug);
    if (!exists) return slug;
  }
  throw new AppError(500, 'Could not generate a unique list slug');
}

const createListTx = db.transaction((user, input) => {
  const id = crypto.randomUUID();
  const slug = createUniqueSlug();
  const now = Date.now();
  const title = String(input.title ?? '').trim();
  const description = cleanOptionalText(input.description);
  const capacity = input.capacity === undefined || input.capacity === null ? null : input.capacity;
  const allowedDomain = normalizeDomain(input.allowedDomain);
  const requireApproval = input.requireApproval ? 1 : 0;
  const allowPlusOne = input.allowPlusOne ? 1 : 0;

  db.prepare(
    `INSERT INTO lists (
       id, slug, organizer_id, title, description, capacity,
       allowed_domain, require_approval, allow_plus_one, is_locked, version, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`
  ).run(
    id,
    slug,
    user.id,
    title,
    description,
    capacity,
    allowedDomain,
    requireApproval,
    allowPlusOne,
    now
  );

  const listRow = getListBySlugOrThrow(slug);
  return {
    list: buildListSummary(listRow, user),
    version: 1,
    promotedUserIds: [],
  };
});

export function createList(user, input) {
  return createListTx.immediate(user, input);
}

export function getMyLists(userId) {
  const createdRows = db
    .prepare(
      `SELECT l.*, u.name AS organizer_name
       FROM lists l
       JOIN users u ON u.id = l.organizer_id
       WHERE l.organizer_id = ?
       ORDER BY l.created_at DESC, l.id DESC`
    )
    .all(userId);

  const created = createdRows.map((row) => {
    const counts = getCounts(row.id);
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description ?? null,
      capacity: row.capacity ?? null,
      allowedDomain: row.allowed_domain ?? null,
      requireApproval: Boolean(row.require_approval),
      allowPlusOne: Boolean(row.allow_plus_one),
      isLocked: Boolean(row.is_locked),
      version: row.version,
      createdAt: row.created_at,
      organizerName: row.organizer_name,
      isOrganizer: true,
      confirmedCount: counts.confirmedCount,
      waitlistCount: counts.waitlistCount,
      pendingCount: counts.pendingCount,
    };
  });

  const joinedRows = db
    .prepare(
      `SELECT
         l.*,
         u.name AS organizer_name,
         e.id AS entry_id,
         e.status AS entry_status,
         e.party_size AS entry_party_size,
         e.display_name AS entry_display_name,
         e.guest_name AS entry_guest_name,
         e.note AS entry_note,
         e.queue_time AS entry_queue_time
       FROM entries e
       JOIN lists l ON l.id = e.list_id
       JOIN users u ON u.id = l.organizer_id
       WHERE e.user_id = ?
       ORDER BY e.updated_at DESC, l.created_at DESC`
    )
    .all(userId);

  const joined = joinedRows.map((row) => {
    const counts = getCounts(row.id);
    const isOrganizer = row.organizer_id === userId;
    const waitlistPosition = getWaitlistPosition(row.id, {
      id: row.entry_id,
      status: row.entry_status,
      queue_time: row.entry_queue_time,
    });
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description ?? null,
      capacity: row.capacity ?? null,
      allowedDomain: row.allowed_domain ?? null,
      requireApproval: Boolean(row.require_approval),
      allowPlusOne: Boolean(row.allow_plus_one),
      isLocked: Boolean(row.is_locked),
      version: row.version,
      createdAt: row.created_at,
      organizerName: row.organizer_name,
      isOrganizer,
      confirmedCount: counts.confirmedCount,
      waitlistCount: counts.waitlistCount,
      pendingCount: isOrganizer ? counts.pendingCount : 0,
      myEntry: {
        id: row.entry_id,
        status: row.entry_status,
        partySize: row.entry_party_size,
        displayName: row.entry_display_name,
        guestName: row.entry_guest_name ?? null,
        note: row.entry_note ?? null,
        waitlistPosition,
      },
    };
  });

  return { created, joined };
}

export function getListDetail(slug, user) {
  const listRow = getListBySlugOrThrow(slug);
  const isOrganizer = listRow.organizer_id === user.id;

  const rows = db
    .prepare(
      `SELECT e.*, u.email
       FROM entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.list_id = ?
       ORDER BY e.queue_time ASC, e.id ASC`
    )
    .all(listRow.id);

  const confirmed = [];
  const waitlisted = [];
  const pending = [];
  let confirmedCount = 0;
  let myEntry = null;

  for (const row of rows) {
    let waitlistPosition = null;
    if (row.status === 'waitlisted') {
      waitlistPosition = waitlisted.length + 1;
    }

    const formatted = formatEntry(row, {
      isOrganizer,
      currentUserId: user.id,
      waitlistPosition,
    });

    if (row.status === 'confirmed') {
      confirmed.push(formatted);
      confirmedCount += row.party_size;
    } else if (row.status === 'waitlisted') {
      waitlisted.push(formatted);
    } else if (row.status === 'pending' && isOrganizer) {
      pending.push(formatted);
    }

    if (row.user_id === user.id) {
      myEntry = formatted;
    }
  }

  const list = formatListSummary(listRow, user, {
    confirmedCount,
    waitlistCount: waitlisted.length,
    pendingCount: isOrganizer ? pending.length : 0,
  });

  return { list, confirmed, waitlisted, pending, myEntry };
}

const updateListTx = db.transaction((slug, user, updates) => {
  const list = getListBySlugOrThrow(slug);
  if (list.organizer_id !== user.id) {
    throw new AppError(403, 'Only the organizer can update this list');
  }

  const title =
    'title' in updates && updates.title !== undefined
      ? String(updates.title).trim()
      : list.title;
  const description =
    'description' in updates && updates.description !== undefined
      ? cleanOptionalText(updates.description)
      : list.description;
  const capacity =
    'capacity' in updates && updates.capacity !== undefined
      ? updates.capacity === null
        ? null
        : updates.capacity
      : list.capacity;
  const allowedDomain =
    'allowedDomain' in updates && updates.allowedDomain !== undefined
      ? normalizeDomain(updates.allowedDomain)
      : list.allowed_domain;
  const requireApproval =
    'requireApproval' in updates && updates.requireApproval !== undefined
      ? updates.requireApproval
        ? 1
        : 0
      : list.require_approval;
  const allowPlusOne =
    'allowPlusOne' in updates && updates.allowPlusOne !== undefined
      ? updates.allowPlusOne
        ? 1
        : 0
      : list.allow_plus_one;
  const isLocked =
    'isLocked' in updates && updates.isLocked !== undefined
      ? updates.isLocked
        ? 1
        : 0
      : list.is_locked;

  const capacityIncreased =
    (capacity === null && list.capacity !== null) ||
    (capacity !== null && list.capacity !== null && capacity > list.capacity);

  db.prepare(
    `UPDATE lists
     SET title = ?,
         description = ?,
         capacity = ?,
         allowed_domain = ?,
         require_approval = ?,
         allow_plus_one = ?,
         is_locked = ?,
         version = version + 1
     WHERE id = ?`
  ).run(
    title,
    description,
    capacity,
    allowedDomain,
    requireApproval,
    allowPlusOne,
    isLocked,
    list.id
  );

  const promotedUserIds = capacityIncreased ? promoteEligibleWaitlist(list.id) : [];
  const updatedRow = getListBySlugOrThrow(slug);

  return {
    list: buildListSummary(updatedRow, user),
    version: updatedRow.version,
    promotedUserIds,
  };
});

export function updateList(slug, user, updates) {
  return updateListTx.immediate(slug, user, updates);
}

const joinListTx = db.transaction((slug, user, input, idempotencyKey) => {
  const list = getListBySlugOrThrow(slug);
  const isOrganizer = list.organizer_id === user.id;
  const cleanKey = cleanOptionalText(idempotencyKey);

  const existing = db
    .prepare(
      `SELECT e.*, u.email
       FROM entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.list_id = ? AND e.user_id = ?`
    )
    .get(list.id, user.id);

  if (existing) {
    if (cleanKey && existing.idempotency_key === cleanKey) {
      const entry = formatEntry(existing, {
        isOrganizer,
        currentUserId: user.id,
        waitlistPosition: getWaitlistPosition(list.id, existing),
      });
      return { entry, replayed: true, version: list.version, promotedUserIds: [] };
    }
    throw new AppError(409, 'You have already joined this list');
  }

  if (list.is_locked && !isOrganizer) {
    throw new AppError(403, 'This list is locked');
  }

  if (list.allowed_domain && !isDomainAllowed(list.allowed_domain, user.email)) {
    throw new AppError(403, `Only @${list.allowed_domain} accounts can join this list`);
  }

  const displayName = String(input.displayName ?? '').trim();
  const guestName = cleanOptionalText(input.guestName);
  const note = cleanOptionalText(input.note);

  if (guestName && !list.allow_plus_one) {
    throw new AppError(400, '+1 guests are not allowed on this list');
  }

  const partySize = guestName ? 2 : 1;
  let status;
  if (list.require_approval && !isOrganizer) {
    status = 'pending';
  } else {
    status = partySize <= getRemainingSlots(list) ? 'confirmed' : 'waitlisted';
  }

  // SQLite .immediate() serializes same-ms contenders so one gets the last spot and the other is waitlisted;
  // a random 128-bit hex id ensures unbiased lexicographic tie-breaking when queue_time matches.
  const entryId = crypto.randomBytes(16).toString('hex');
  const now = Date.now();

  db.prepare(
    `INSERT INTO entries (
       id, list_id, user_id, display_name, guest_name, party_size,
       note, status, queue_time, idempotency_key, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entryId,
    list.id,
    user.id,
    displayName,
    guestName,
    partySize,
    note,
    status,
    now,
    cleanKey,
    now,
    now
  );

  const version = bumpListVersion(list.id);
  const createdRow = fetchEntryWithEmail(entryId, list.id);
  const entry = formatEntry(createdRow, {
    isOrganizer,
    currentUserId: user.id,
    waitlistPosition: getWaitlistPosition(list.id, createdRow),
  });

  return { entry, replayed: false, version, promotedUserIds: [] };
});

export function joinList(slug, user, input, idempotencyKey) {
  return joinListTx.immediate(slug, user, input, idempotencyKey);
}

const updateEntryTx = db.transaction((slug, entryId, user, updates) => {
  const list = getListBySlugOrThrow(slug);
  const isOrganizer = list.organizer_id === user.id;
  const entry = fetchEntryWithEmail(entryId, list.id);
  if (!entry) {
    throw new AppError(404, 'Entry not found');
  }
  if (entry.user_id !== user.id) {
    throw new AppError(403, 'You can only edit your own entry');
  }
  if (list.is_locked && !isOrganizer) {
    throw new AppError(403, 'This list is locked');
  }
  if (entry.status === 'rejected') {
    throw new AppError(409, 'Rejected entries cannot be edited');
  }

  const displayName =
    'displayName' in updates && updates.displayName !== undefined
      ? String(updates.displayName).trim()
      : entry.display_name;
  const guestName =
    'guestName' in updates && updates.guestName !== undefined
      ? cleanOptionalText(updates.guestName)
      : entry.guest_name;
  const note =
    'note' in updates && updates.note !== undefined
      ? cleanOptionalText(updates.note)
      : entry.note;

  if (guestName && guestName !== entry.guest_name && !list.allow_plus_one) {
    throw new AppError(400, '+1 guests are not allowed on this list');
  }

  const newPartySize = guestName ? 2 : 1;
  const oldPartySize = entry.party_size;

  if (entry.status === 'confirmed' && newPartySize > oldPartySize) {
    if (getRemainingSlots(list) < 1) {
      throw new AppError(409, 'No free spot available to add a +1 guest');
    }
  }

  db.prepare(
    `UPDATE entries
     SET display_name = ?,
         guest_name = ?,
         party_size = ?,
         note = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(displayName, guestName, newPartySize, note, Date.now(), entry.id);

  let promotedUserIds = [];
  if (
    (entry.status === 'confirmed' || entry.status === 'waitlisted') &&
    newPartySize < oldPartySize
  ) {
    promotedUserIds = promoteEligibleWaitlist(list.id);
  }

  const version = bumpListVersion(list.id);
  const updatedRow = fetchEntryWithEmail(entry.id, list.id);

  return {
    entry: formatEntry(updatedRow, {
      isOrganizer,
      currentUserId: user.id,
      waitlistPosition: getWaitlistPosition(list.id, updatedRow),
    }),
    version,
    promotedUserIds,
  };
});

export function updateEntry(slug, entryId, user, updates) {
  return updateEntryTx.immediate(slug, entryId, user, updates);
}

const deleteEntryTx = db.transaction((slug, entryId, user) => {
  const list = getListBySlugOrThrow(slug);
  const isOrganizer = list.organizer_id === user.id;
  const entry = fetchEntryWithEmail(entryId, list.id);
  if (!entry) {
    throw new AppError(404, 'Entry not found');
  }
  const isOwner = entry.user_id === user.id;
  if (!isOwner && !isOrganizer) {
    throw new AppError(403, 'You are not allowed to remove this entry');
  }
  if (list.is_locked && !isOrganizer) {
    throw new AppError(403, 'This list is locked');
  }

  db.prepare('DELETE FROM entries WHERE id = ?').run(entry.id);

  const promotedUserIds =
    entry.status === 'confirmed' ? promoteEligibleWaitlist(list.id) : [];
  const version = bumpListVersion(list.id);

  return { deletedId: entryId, version, promotedUserIds };
});

export function deleteEntry(slug, entryId, user) {
  return deleteEntryTx.immediate(slug, entryId, user);
}

const reviewEntryTx = db.transaction((slug, entryId, user, decision) => {
  const list = getListBySlugOrThrow(slug);
  if (list.organizer_id !== user.id) {
    throw new AppError(403, 'Only the organizer can review entries');
  }
  const entry = fetchEntryWithEmail(entryId, list.id);
  if (!entry) {
    throw new AppError(404, 'Entry not found');
  }
  if (entry.status !== 'pending') {
    throw new AppError(409, 'Only pending entries can be reviewed');
  }

  let nextStatus;
  if (decision === 'reject') {
    nextStatus = 'rejected';
  } else if (decision === 'approve') {
    nextStatus = entry.party_size <= getRemainingSlots(list) ? 'confirmed' : 'waitlisted';
  } else {
    throw new AppError(400, "Decision must be 'approve' or 'reject'");
  }

  db.prepare(
    `UPDATE entries
     SET status = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextStatus, Date.now(), entry.id);

  const version = bumpListVersion(list.id);
  const updatedRow = fetchEntryWithEmail(entry.id, list.id);

  return {
    entry: formatEntry(updatedRow, {
      isOrganizer: true,
      currentUserId: user.id,
      waitlistPosition: getWaitlistPosition(list.id, updatedRow),
    }),
    version,
    promotedUserIds: [],
  };
});

export function reviewEntry(slug, entryId, user, decision) {
  return reviewEntryTx.immediate(slug, entryId, user, decision);
}

export function getListForExport(slug, user) {
  const list = getListBySlugOrThrow(slug);
  if (list.organizer_id !== user.id) {
    throw new AppError(403, 'Only the organizer can export this list');
  }
  const detail = getListDetail(slug, user);
  return {
    list: detail.list,
    confirmed: detail.confirmed,
    waitlisted: detail.waitlisted,
    pending: detail.pending,
  };
}
