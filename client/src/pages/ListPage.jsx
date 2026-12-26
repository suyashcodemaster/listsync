import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.js';
import EntryForm from '../components/EntryForm.jsx';
import ExportBar from '../components/ExportBar.jsx';

const POLL_MS = 4000;
const BTN = 'inline-flex min-h-[44px] items-center justify-center rounded-xl text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60';
const INITIAL_UI = {
  busy: null,
  editing: false,
  confirmLeave: false,
  confirmRemoveId: null,
  formError: '',
  actionError: '',
  promoted: false,
  linkState: 'idle',
  cap: { value: '', error: '', saved: false },
};
const STATUS_META = {
  confirmed: ['Confirmed', "You're on the list!", 'border-emerald-200 bg-emerald-50', 'text-emerald-900', 'text-emerald-700', 'bg-emerald-500'],
  waitlisted: ['', "You'll be promoted automatically if a spot opens up.", 'border-amber-200 bg-amber-50', 'text-amber-900', 'text-amber-800', 'bg-amber-500'],
  pending: ['Pending approval', 'Waiting for the organizer to review your request.', 'border-amber-200 bg-amber-50', 'text-amber-900', 'text-amber-800', 'bg-amber-500'],
  rejected: ['Declined', 'Your request to join this list was declined by the organizer.', 'border-rose-200 bg-rose-50', 'text-rose-900', 'text-rose-700', 'bg-rose-500'],
};
const ICON_PATHS = {
  back: <path d="M12.5 15 7.5 10l5-5" />,
  close: <path d="M5 5l10 10M15 5L5 15" />,
  check: <path d="M4.5 10.5 8 14l7.5-8" />,
  lock: <><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 6 0v3" /></>,
  unlock: <><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 0 1 5.7-1.2" /></>,
  link: <><path d="M8.5 11.5a3.5 3.5 0 0 0 4.95 0l2.12-2.12a3.5 3.5 0 0 0-4.95-4.95L9.4 5.65" /><path d="M11.5 8.5a3.5 3.5 0 0 0-4.95 0L4.43 10.62a3.5 3.5 0 0 0 4.95 4.95l1.22-1.22" /></>,
};

const getErrStatus = (err) => (err instanceof ApiError ? err.status : err?.status);
const getErrMsg = (err, fallback) => (err?.message?.trim() ? err.message : fallback);
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* Restricted WebView fallback below. */ }
  }
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
  document.body.appendChild(ta);
  try {
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(ta);
  }
}

const Icon = ({ name }) => (
  <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={name === 'check' ? 2.2 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICON_PATHS[name]}
  </svg>
);

function EntryInfo({ entry }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-slate-900 break-words">{entry.displayName}</span>
        {entry.isMine && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">You</span>}
        {entry.guestName && <span className="text-sm font-medium text-slate-600 break-words">(+1: {entry.guestName})</span>}
      </div>
      {entry.note && <p className="mt-0.5 text-sm text-slate-500 break-words">{entry.note}</p>}
      {entry.email && <p className="mt-0.5 text-xs text-slate-400 break-all">{entry.email}</p>}
    </div>
  );
}

function RosterCard({ title, badge, amber, meta, empty, entries, isOrg, confirmId, busy, onAsk, onCancel, onRemove }) {
  const pill = amber ? 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200';
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${pill}`}>{badge}</span>
        </div>
        {meta && <span className="text-xs font-medium text-slate-500">{meta}</span>}
      </div>
      {entries.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-slate-500">{empty}</div>
      ) : (
        <ol className="divide-y divide-slate-100">
          {entries.map((entry, i) => {
            const removing = busy === `remove:${entry.id}`;
            return (
              <li key={entry.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={`mt-0.5 inline-flex min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${pill}`}>
                    {amber ? `#${entry.waitlistPosition ?? i + 1}` : i + 1}
                  </span>
                  <EntryInfo entry={entry} />
                </div>
                {isOrg && (
                  <div className="flex shrink-0 items-center gap-2 pl-12 sm:pl-0">
                    {confirmId === entry.id ? (
                      <>
                        <button type="button" disabled={removing} onClick={() => onRemove(entry.id)} className={`${BTN} bg-rose-600 px-3.5 text-white hover:bg-rose-700`}>{removing ? 'Removing…' : 'Confirm'}</button>
                        <button type="button" disabled={removing} onClick={onCancel} className={`${BTN} border border-slate-300 bg-white px-3.5 font-medium text-slate-700 hover:bg-slate-50`}>Cancel</button>
                      </>
                    ) : (
                      <button type="button" disabled={removing} onClick={() => onAsk(entry.id)} className={`${BTN} border border-rose-200 bg-rose-50 px-3.5 font-medium text-rose-700 hover:bg-rose-100`}>Remove</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default function ListPage({ slug, user, navigate }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState('loading'); // 'loading' | 'ready' | 'notFound' | 'error'
  const [loadError, setLoadError] = useState('');
  const [isLive, setIsLive] = useState(() => isOnline());
  const [ui, setUi] = useState(INITIAL_UI);

  const mountedRef = useRef(true);
  const slugRef = useRef(slug);
  const reqSeqRef = useRef(0);
  const prevStatusRef = useRef(null);
  const capDirtyRef = useRef(false);
  const timersRef = useRef({ copy: null, cap: null });
  slugRef.current = slug;

  const patchUi = useCallback((next) => setUi((u) => ({ ...u, ...next })), []);
  const isCurrent = useCallback((target) => mountedRef.current && slugRef.current === target, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(timersRef.current.copy);
      clearTimeout(timersRef.current.cap);
    };
  }, []);

  const fetchList = useCallback(async (silent = false) => {
    if (!slug) { setData(null); setView('notFound'); return; }
    const seq = ++reqSeqRef.current;
    if (!silent) { setView('loading'); setLoadError(''); }
    try {
      const next = await api.getList(slug);
      if (!isCurrent(slug) || seq !== reqSeqRef.current) return;
      const nextStatus = next?.myEntry?.status ?? null;
      const promoted = prevStatusRef.current === 'waitlisted' && nextStatus === 'confirmed';
      prevStatusRef.current = nextStatus;
      setData(next);
      setView('ready');
      setLoadError('');
      setIsLive(isOnline());
      setUi((u) => {
        const capVal = next?.list?.capacity == null ? '' : String(next.list.capacity);
        const cap = !capDirtyRef.current && u.cap.value !== capVal ? { ...u.cap, value: capVal } : u.cap;
        return promoted || cap !== u.cap ? { ...u, ...(promoted ? { promoted: true } : {}), cap } : u;
      });
    } catch (err) {
      if (!isCurrent(slug) || seq !== reqSeqRef.current) return;
      if (getErrStatus(err) === 404) { setData(null); setView('notFound'); }
      else if (!silent) { setLoadError(getErrMsg(err, 'Could not load this list. Please try again.')); setView('error'); }
      else setIsLive(false);
    }
  }, [slug, isCurrent]);

  useEffect(() => {
    prevStatusRef.current = null;
    capDirtyRef.current = false;
    clearTimeout(timersRef.current.copy);
    clearTimeout(timersRef.current.cap);
    setData(null);
    setLoadError('');
    setIsLive(isOnline());
    setUi(INITIAL_UI);
    fetchList(false);
  }, [slug, fetchList]);

  const loadedSlug = view === 'ready' ? data?.list?.slug ?? null : null;
  useEffect(() => {
    if (!slug || loadedSlug !== slug) return undefined;
    const poll = () => document.visibilityState === 'visible' && isOnline() && fetchList(true);
    const refresh = () => fetchList(true);
    const onVis = () => document.visibilityState === 'visible' && refresh();
    const onOff = () => setIsLive(false);
    const id = setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', onOff);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', onOff);
    };
  }, [slug, loadedSlug, fetchList]);

  const list = data?.list ?? null;
  const confirmed = data?.confirmed ?? [];
  const waitlisted = data?.waitlisted ?? [];
  const pending = data?.pending ?? [];
  const myEntry = data?.myEntry ?? null;
  const canModify = Boolean(myEntry && myEntry.status !== 'rejected' && list && (!list.isLocked || list.isOrganizer));
  const shareUrl = list && typeof window !== 'undefined' ? `${window.location.origin}/l/${list.slug}` : '';

  useEffect(() => {
    if (!canModify && (ui.editing || ui.confirmLeave)) patchUi({ editing: false, formError: '', confirmLeave: false });
  }, [canModify, ui.editing, ui.confirmLeave, patchUi]);

  const runAction = async (key, fn, fallback, { onOk, onErr } = {}) => {
    patchUi({ actionError: '', busy: key });
    try {
      await fn();
      if (!isCurrent(slug)) return;
      onOk?.();
      await fetchList(true);
    } catch (err) {
      if (!isCurrent(slug)) return;
      const msg = getErrMsg(err, fallback);
      if (onErr) onErr(msg); else patchUi({ actionError: msg });
      if (key === 'join' && (getErrStatus(err) === 409 || getErrStatus(err) === 403)) fetchList(true);
    } finally {
      if (isCurrent(slug)) setUi((u) => (u.busy === key ? { ...u, busy: null } : u));
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    const ok = await copyText(shareUrl);
    if (!isCurrent(slug)) return;
    patchUi({ linkState: ok ? 'copied' : 'manual' });
    clearTimeout(timersRef.current.copy);
    if (ok) timersRef.current.copy = setTimeout(() => mountedRef.current && patchUi({ linkState: 'idle' }), 2500);
  };

  const handleCapSave = (e) => {
    e.preventDefault();
    const trimmed = ui.cap.value.trim();
    const num = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && (!/^\d+$/.test(trimmed) || !Number.isInteger(num) || num < 1 || num > 10000)) {
      patchUi({ cap: { ...ui.cap, saved: false, error: 'Enter a whole number between 1 and 10000, or leave blank for unlimited.' } });
      return;
    }
    patchUi({ cap: { ...ui.cap, saved: false, error: '' } });
    runAction('cap', () => api.updateList(slug, { capacity: num }), 'Could not update capacity. Please try again.', {
      onOk: () => {
        capDirtyRef.current = false;
        patchUi({ cap: { value: num == null ? '' : String(num), error: '', saved: true } });
        clearTimeout(timersRef.current.cap);
        timersRef.current.cap = setTimeout(() => mountedRef.current && setUi((u) => ({ ...u, cap: { ...u.cap, saved: false } })), 2500);
      },
      onErr: (error) => setUi((u) => ({ ...u, cap: { ...u.cap, error } })),
    });
  };

  const removeRow = (id) => runAction(`remove:${id}`, () => api.deleteEntry(slug, id), 'Could not remove this entry. Please try again.', { onOk: () => patchUi({ confirmRemoveId: null }) });

  if (view === 'loading') {
    return (
      <div className="space-y-4">
        <div className="h-11 w-32 animate-pulse rounded-xl bg-slate-200" />
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="h-7 w-2/3 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
          <div className="flex gap-2"><div className="h-8 w-28 animate-pulse rounded-full bg-slate-100" /><div className="h-8 w-24 animate-pulse rounded-full bg-slate-100" /></div>
        </div>
        <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white shadow-sm" />
      </div>
    );
  }

  if (view !== 'ready' || !list) {
    const missing = view === 'notFound';
    return (
      <div className={`rounded-2xl border bg-white p-6 text-center shadow-sm sm:p-8 ${missing ? 'border-slate-200' : 'border-rose-200'}`}>
        <h1 className="text-xl font-bold text-slate-900">{missing ? 'List not found' : 'Unable to load list'}</h1>
        <p className={`mt-2 text-sm ${missing ? 'text-slate-600' : 'text-rose-700'}`} role={missing ? undefined : 'alert'}>
          {missing ? 'This list link may be invalid or no longer available.' : loadError || 'Something went wrong while loading this list.'}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          {!missing && <button type="button" onClick={() => fetchList(false)} className={`${BTN} bg-indigo-600 px-5 text-white hover:bg-indigo-700`}>Try Again</button>}
          <button type="button" onClick={() => navigate('/')} className={`${BTN} gap-2 px-5 ${missing ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-50'}`}>
            <Icon name="back" /> Back to My Lists
          </button>
        </div>
      </div>
    );
  }

  const capLabel = list.capacity == null ? '∞' : String(list.capacity);
  const progress = list.capacity > 0 ? Math.min(100, Math.round((list.confirmedCount / list.capacity) * 100)) : null;
  const isFull = list.capacity != null && list.confirmedCount >= list.capacity;
  const meta = myEntry ? STATUS_META[myEntry.status] : null;
  const statusTitle = myEntry?.status === 'waitlisted' ? `#${myEntry.waitlistPosition ?? '?'} on waitlist` : meta?.[0];

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => navigate('/')} className={`${BTN} -ml-2 gap-1.5 px-2.5 font-medium text-indigo-700 hover:bg-indigo-50`}>
            <Icon name="back" /> Back to My Lists
          </button>
          <span aria-live="polite" className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${isLive ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
            <span className={`h-2 w-2 rounded-full ${isLive ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />
            {isLive ? 'Live' : 'Reconnecting…'}
          </span>
        </div>

        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 break-words">{list.title}</h1>
        {list.description && <p className="mt-1.5 whitespace-pre-line text-sm text-slate-600 break-words">{list.description}</p>}
        <p className="mt-2 text-xs font-medium text-slate-500">Organized by {list.organizerName}{list.isOrganizer ? ' (You)' : ''}</p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 tabular-nums">Confirmed: {list.confirmedCount} / {capLabel}</span>
              {isFull && <span className="text-xs font-semibold text-amber-700">Full</span>}
            </div>
            {progress !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className={`h-full rounded-full transition-all duration-300 ${isFull ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 sm:min-w-[8rem] sm:flex-col sm:justify-center sm:text-center">
            <span className="text-xs font-medium text-slate-500">Waitlist</span>
            <span className="text-sm font-bold text-slate-900 tabular-nums">{list.waitlistCount}</span>
          </div>
        </div>

        {(list.isLocked || list.requireApproval || list.allowPlusOne || list.allowedDomain) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {list.isLocked && <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"><Icon name="lock" />Locked</span>}
            {list.requireApproval && <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Approval Required</span>}
            {list.allowPlusOne && <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">+1 Allowed</span>}
            {list.allowedDomain && <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 break-all">@{list.allowedDomain} only</span>}
          </div>
        )}
      </header>

      {ui.promoted && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-emerald-900 shadow-sm">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"><Icon name="check" /></span>
            <p className="text-sm font-semibold">You&apos;re off the waitlist and confirmed!</p>
          </div>
          <button type="button" onClick={() => patchUi({ promoted: false })} aria-label="Dismiss promotion notice" className={`${BTN} min-w-[44px] shrink-0 text-emerald-700 hover:bg-emerald-100`}><Icon name="close" /></button>
        </div>
      )}

      {ui.actionError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span className="min-w-0 break-words">{ui.actionError}</span>
          <button type="button" onClick={() => patchUi({ actionError: '' })} aria-label="Dismiss error" className={`${BTN} min-w-[44px] shrink-0 text-rose-700 hover:bg-rose-100`}><Icon name="close" /></button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        {myEntry ? (
          <div className="space-y-4">
            <div className={`rounded-xl border px-4 py-3 ${meta[2]}`}>
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta[5]}`} />
                <h2 className={`text-base font-bold ${meta[3]}`}>{statusTitle}</h2>
              </div>
              <p className={`mt-1 text-sm ${meta[4]}`}>{meta[1]}</p>
            </div>
            {ui.editing ? (
              <div>
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Edit your entry</h3>
                <EntryForm
                  mode="edit"
                  initialValues={{
                    displayName: myEntry.displayName,
                    guestName: myEntry.guestName ?? '',
                    note: myEntry.note ?? '',
                  }}
                  allowPlusOne={list.allowPlusOne}
                  defaultDisplayName={user?.name || ''}
                  submitting={ui.busy === 'edit'}
                  error={ui.formError}
                  onCancel={() => patchUi({ editing: false, formError: '' })}
                  onSubmit={(payload) => {
                    patchUi({ formError: '' });
                    return runAction('edit', () => api.updateEntry(slug, myEntry.id, payload), 'Could not update your entry. Please try again.', {
                      onOk: () => patchUi({ editing: false }),
                      onErr: (formError) => patchUi({ formError }),
                    });
                  }}
                />
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your entry</p>
                  <p className="mt-1 text-base font-semibold text-slate-900 break-words">
                    {myEntry.displayName}
                    {myEntry.guestName && <span className="font-normal text-slate-600"> (+1: {myEntry.guestName})</span>}
                  </p>
                  {myEntry.note && <p className="mt-1 text-sm text-slate-600 break-words">{myEntry.note}</p>}
                </div>
                {canModify ? (ui.confirmLeave ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm font-medium text-rose-900">Leave this list? Your spot will be given up.</p>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        disabled={ui.busy === 'leave'}
                        onClick={() => runAction('leave', () => api.deleteEntry(slug, myEntry.id), 'Could not leave this list. Please try again.', {
                          onOk: () => patchUi({ confirmLeave: false, editing: false, formError: '' }),
                        })}
                        className={`${BTN} bg-rose-600 px-4 text-white hover:bg-rose-700`}
                      >
                        {ui.busy === 'leave' ? 'Leaving…' : 'Yes, leave'}
                      </button>
                      <button type="button" disabled={ui.busy === 'leave'} onClick={() => patchUi({ confirmLeave: false })} className={`${BTN} border border-slate-300 bg-white px-4 font-medium text-slate-700 hover:bg-slate-50`}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => patchUi({ formError: '', editing: true })} className={`${BTN} border border-indigo-200 bg-indigo-50 px-4 text-indigo-700 hover:bg-indigo-100`}>Edit</button>
                    <button type="button" onClick={() => patchUi({ confirmLeave: true })} className={`${BTN} border border-rose-200 bg-white px-4 text-rose-700 hover:bg-rose-50`}>Leave</button>
                  </div>
                )) : (myEntry.status !== 'rejected' && list.isLocked && !list.isOrganizer && (
                  <p className="text-sm text-slate-500">This list is locked. Editing and leaving are currently paused.</p>
                ))}
              </>
            )}
          </div>
        ) : !list.domainAllowed ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="text-base font-bold text-amber-900">Domain restricted</h2>
            <p className="mt-1.5 text-sm text-amber-800 break-words">
              Only <span className="font-semibold">@{list.allowedDomain}</span> accounts can join this list. You&apos;re signed in as <span className="font-semibold break-all">{user?.email || 'your current account'}</span>.
            </p>
          </div>
        ) : list.isLocked && !list.isOrganizer ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="flex items-center gap-2 text-rose-900"><Icon name="lock" /><h2 className="text-base font-bold">This list is locked</h2></div>
            <p className="mt-1.5 text-sm text-rose-700">The organizer has closed this list to new sign-ups right now.</p>
          </div>
        ) : (
          <div>
            <h2 className="text-lg font-bold text-slate-900">Join this list</h2>
            <p className={`mt-1 text-sm ${(list.requireApproval && !list.isOrganizer) || isFull ? 'text-amber-700' : 'text-slate-500'}`}>
              {list.requireApproval && !list.isOrganizer ? 'Requests require organizer approval before confirmation.' : isFull ? 'This list is currently full — new sign-ups are placed on the waitlist.' : 'Reserve your spot below. Updates stay in sync automatically.'}
            </p>
            <div className="mt-4">
              <EntryForm
                mode="join"
                allowPlusOne={list.allowPlusOne}
                defaultDisplayName={user?.name || ''}
                submitting={ui.busy === 'join'}
                error={ui.formError}
                onSubmit={(payload, key) => {
                  patchUi({ formError: '' });
                  return runAction('join', () => api.joinList(slug, payload, key), 'Could not join this list. Please try again.', {
                    onErr: (formError) => patchUi({ formError }),
                  });
                }}
              />
            </div>
          </div>
        )}
      </section>

      {list.isOrganizer && (
        <section className="space-y-5 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">Organizer Controls</h2>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">Organizer</span>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="button" onClick={handleCopyLink} className={`${BTN} flex-1 gap-2 px-4 text-white ${ui.linkState === 'copied' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
              <Icon name={ui.linkState === 'copied' ? 'check' : 'link'} /> {ui.linkState === 'copied' ? 'Link copied!' : 'Copy Share Link'}
            </button>
            <button
              type="button"
              disabled={ui.busy === 'lock'}
              onClick={() => runAction('lock', () => api.updateList(slug, { isLocked: !list.isLocked }), 'Could not update lock status. Please try again.')}
              className={`${BTN} flex-1 gap-2 border px-4 ${list.isLocked ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'border-rose-300 bg-white text-rose-700 hover:bg-rose-50'}`}
            >
              <Icon name={list.isLocked ? 'unlock' : 'lock'} /> {ui.busy === 'lock' ? 'Updating…' : list.isLocked ? 'Unlock List' : 'Lock List'}
            </button>
          </div>

          {ui.linkState === 'manual' && shareUrl && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <label htmlFor="share-link-fallback" className="block text-xs font-semibold text-amber-900">Copy this link manually:</label>
              <input id="share-link-fallback" type="text" readOnly value={shareUrl} onFocus={(e) => e.target.select()} className="mt-1.5 min-h-[44px] w-full rounded-lg border border-amber-300 bg-white px-3 text-sm text-slate-800" />
            </div>
          )}

          <form onSubmit={handleCapSave} noValidate className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
            <label htmlFor="list-capacity-input" className="block text-sm font-semibold text-slate-900">Capacity</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="list-capacity-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={10000}
                step={1}
                placeholder="Unlimited"
                value={ui.cap.value}
                onChange={(e) => {
                  capDirtyRef.current = true;
                  patchUi({ cap: { value: e.target.value, error: '', saved: false } });
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:flex-1"
              />
              <button type="submit" disabled={ui.busy === 'cap'} className={`${BTN} bg-slate-900 px-5 text-white hover:bg-slate-800`}>{ui.busy === 'cap' ? 'Saving…' : 'Save'}</button>
            </div>
            <p className="mt-2 text-xs text-slate-500">Leave blank for unlimited (1–10,000 max). Raising capacity promotes waitlisted entries; lowering keeps existing confirmed spots.</p>
            {ui.cap.error && <p className="mt-1.5 text-xs font-medium text-rose-700" role="alert">{ui.cap.error}</p>}
            {ui.cap.saved && <p className="mt-1.5 text-xs font-semibold text-emerald-700" role="status">Capacity updated.</p>}
          </form>

          {pending.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-200 bg-white">
              <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50 px-4 py-3">
                <h3 className="text-sm font-bold text-amber-950">Pending Approvals</h3>
                <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-900 tabular-nums">{pending.length}</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {pending.map((entry) => {
                  const approving = ui.busy === `approve:${entry.id}`;
                  const rejecting = ui.busy === `reject:${entry.id}`;
                  return (
                    <li key={entry.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <EntryInfo entry={entry} />
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={approving || rejecting}
                          onClick={() => runAction(`approve:${entry.id}`, () => api.reviewEntry(slug, entry.id, 'approve'), 'Could not approve this request. Please try again.')}
                          className={`${BTN} flex-1 bg-emerald-600 px-4 text-white hover:bg-emerald-700 sm:flex-none`}
                        >
                          {approving ? 'Approving…' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={approving || rejecting}
                          onClick={() => runAction(`reject:${entry.id}`, () => api.reviewEntry(slug, entry.id, 'reject'), 'Could not reject this request. Please try again.')}
                          className={`${BTN} flex-1 border border-rose-200 bg-rose-50 px-4 text-rose-700 hover:bg-rose-100 sm:flex-none`}
                        >
                          {rejecting ? 'Rejecting…' : 'Reject'}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="border-t border-indigo-200/70 pt-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-800">Export List</h3>
            <ExportBar slug={list.slug} title={list.title} />
          </div>
        </section>
      )}

      <RosterCard
        title="Confirmed"
        badge={`${list.confirmedCount} / ${capLabel}`}
        meta={confirmed.length > 0 && confirmed.length !== list.confirmedCount ? `${confirmed.length} ${confirmed.length === 1 ? 'entry' : 'entries'}` : ''}
        empty="No one is confirmed yet."
        entries={confirmed}
        isOrg={list.isOrganizer}
        confirmId={ui.confirmRemoveId}
        busy={ui.busy}
        onAsk={(id) => patchUi({ confirmRemoveId: id })}
        onCancel={() => patchUi({ confirmRemoveId: null })}
        onRemove={removeRow}
      />
      <RosterCard
        title="Waitlist"
        badge={waitlisted.length}
        amber
        empty="Waitlist is empty."
        entries={waitlisted}
        isOrg={list.isOrganizer}
        confirmId={ui.confirmRemoveId}
        busy={ui.busy}
        onAsk={(id) => patchUi({ confirmRemoveId: id })}
        onCancel={() => patchUi({ confirmRemoveId: null })}
        onRemove={removeRow}
      />
    </div>
  );
}
