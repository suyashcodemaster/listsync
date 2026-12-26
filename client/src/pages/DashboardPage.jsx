import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function getStatusBadge(entry) {
  if (!entry) return null;
  const styles = {
    confirmed: ['Confirmed', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
    waitlisted: [entry.waitlistPosition ? `Waitlist #${entry.waitlistPosition}` : 'Waitlist', 'bg-amber-50 text-amber-800 ring-amber-200'],
    pending: ['Pending', 'bg-amber-50 text-amber-800 ring-amber-200'],
    rejected: ['Declined', 'bg-rose-50 text-rose-700 ring-rose-200'],
  };
  const hit = styles[entry.status];
  return hit ? { label: hit[0], className: hit[1] } : null;
}

const pill = 'inline-flex items-center rounded-full px-2.5 py-1 ring-1 ring-inset';

export default function DashboardPage({ user, navigate }) {
  const [created, setCreated] = useState([]);
  const [joined, setJoined] = useState([]);
  const [tab, setTab] = useState('created');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const tabPickedRef = useRef(false);

  const loadLists = useCallback(async ({ silent = false } = {}) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const data = await api.getMyLists();
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      const c = Array.isArray(data.created) ? data.created : [];
      const j = Array.isArray(data.joined) ? data.joined : [];
      setCreated(c);
      setJoined(j);
      setError('');
      if (!tabPickedRef.current) {
        tabPickedRef.current = true;
        if (c.length === 0 && j.length > 0) setTab('joined');
      }
    } catch (err) {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setError(err?.message || 'Could not load your lists.');
      }
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    loadLists();
    return () => { mountedRef.current = false; };
  }, [loadLists, user?.id]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') loadLists({ silent: true }); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadLists]);

  const items = tab === 'created' ? created : joined;
  const tabs = [
    { id: 'created', label: 'Created by Me', count: created.length },
    { id: 'joined', label: 'Joined by Me', count: joined.length },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Lists</h1>
          <p className="truncate text-sm text-slate-500">Track lists you organize and spots you have joined.</p>
        </div>
        <button type="button" onClick={() => navigate('/create')} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">
          + New List
        </button>
      </div>

      <div role="tablist" aria-label="List views" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {tabs.map(({ id, label, count }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
            >
              <span>{label}</span>
              <span className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading lists">
          {[0, 1].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white p-4">
              <div className="h-5 w-1/2 rounded bg-slate-200" />
              <div className="mt-4 flex gap-2">
                <div className="h-6 w-20 rounded-full bg-slate-100" />
                <div className="h-6 w-24 rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button type="button" onClick={() => loadLists()} className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700">Retry</button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            {tab === 'created' ? 'No lists created yet' : "You haven't joined any lists yet"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {tab === 'created' ? 'Create a live signup list and share the link in WhatsApp or chat.' : 'Open a shared ListSync link to claim a spot on a list.'}
          </p>
          {tab === 'created' && (
            <button type="button" onClick={() => navigate('/create')} className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700">+ New List</button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const cap = item.capacity ?? '∞';
            const badge = tab === 'joined' ? getStatusBadge(item.myEntry) : null;
            const showPills = badge || item.waitlistCount > 0 || (tab === 'created' && item.pendingCount > 0) || item.isLocked || item.allowedDomain || (tab === 'joined' && item.myEntry?.guestName);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(`/l/${encodeURIComponent(item.slug)}`)}
                className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md active:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-semibold text-slate-900">{item.title}</h2>
                    {tab === 'joined' && !item.isOrganizer && (
                      <p className="mt-0.5 truncate text-xs text-slate-500">Organized by {item.organizerName}</p>
                    )}
                  </div>
                  <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset ${badge ? badge.className : 'bg-emerald-50 text-emerald-700 ring-emerald-200'}`}>
                    {badge ? badge.label : `${item.confirmedCount} / ${cap}`}
                  </span>
                </div>
                {showPills && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium">
                    {badge && <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 tabular-nums text-slate-700">{item.confirmedCount} / {cap} confirmed</span>}
                    {item.waitlistCount > 0 && <span className={`${pill} bg-amber-50 tabular-nums text-amber-800 ring-amber-200`}>{item.waitlistCount} waitlist</span>}
                    {tab === 'created' && item.pendingCount > 0 && <span className={`${pill} bg-indigo-50 tabular-nums text-indigo-700 ring-indigo-200`}>{item.pendingCount} pending</span>}
                    {item.isLocked && <span className={`${pill} bg-rose-50 text-rose-700 ring-rose-200`}>Locked</span>}
                    {item.allowedDomain && <span className={`${pill} bg-slate-100 text-slate-600 ring-slate-200`}>@{item.allowedDomain}</span>}
                    {tab === 'joined' && item.myEntry?.guestName && <span className={`${pill} bg-indigo-50 text-indigo-700 ring-indigo-200`}>+1: {item.myEntry.guestName}</span>}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
