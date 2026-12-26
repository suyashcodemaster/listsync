import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function getEntryStatusBadge(myEntry) {
  if (!myEntry) return null;
  switch (myEntry.status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
      };
    case 'waitlisted':
      return {
        label: myEntry.waitlistPosition
          ? `Waitlist #${myEntry.waitlistPosition}`
          : 'Waitlist',
        className: 'bg-amber-50 text-amber-800 ring-amber-200',
      };
    case 'pending':
      return {
        label: 'Pending',
        className: 'bg-amber-50 text-amber-800 ring-amber-200',
      };
    case 'rejected':
      return {
        label: 'Declined',
        className: 'bg-rose-50 text-rose-700 ring-rose-200',
      };
    default:
      return null;
  }
}

export default function DashboardPage({ user, navigate }) {
  const [created, setCreated] = useState([]);
  const [joined, setJoined] = useState([]);
  const [tab, setTab] = useState('created');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const initialTabChosenRef = useRef(false);

  const loadLists = useCallback(async ({ silent = false } = {}) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const data = await api.getMyLists();
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      const createdList = Array.isArray(data.created) ? data.created : [];
      const joinedList = Array.isArray(data.joined) ? data.joined : [];
      setCreated(createdList);
      setJoined(joinedList);
      setError('');
      if (!initialTabChosenRef.current) {
        initialTabChosenRef.current = true;
        if (createdList.length === 0 && joinedList.length > 0) {
          setTab('joined');
        }
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      setError(err?.message || 'Could not load your lists.');
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    loadLists();
    return () => {
      mountedRef.current = false;
    };
  }, [loadLists, user?.id]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        loadLists({ silent: true });
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [loadLists]);

  function openList(slug) {
    navigate(`/l/${encodeURIComponent(slug)}`);
  }

  const activeItems = tab === 'created' ? created : joined;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Lists</h1>
          <p className="truncate text-sm text-slate-500">
            Track lists you organize and spots you have joined.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/create')}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
        >
          + New List
        </button>
      </div>

      <div
        role="tablist"
        aria-label="List views"
        className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'created'}
          onClick={() => setTab('created')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${
            tab === 'created'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span>Created by Me</span>
          <span
            className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
              tab === 'created' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {created.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'joined'}
          onClick={() => setTab('joined')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${
            tab === 'joined'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span>Joined by Me</span>
          <span
            className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
              tab === 'joined' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {joined.length}
          </span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading lists">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div className="h-5 w-1/2 rounded bg-slate-200" />
              <div className="mt-4 flex gap-2">
                <div className="h-6 w-20 rounded-full bg-slate-100" />
                <div className="h-6 w-24 rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm"
        >
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => loadLists()}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Retry
          </button>
        </div>
      ) : activeItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          {tab === 'created' ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">No lists created yet</h2>
              <p className="mt-1 text-sm text-slate-500">
                Create a live signup list and share the link in WhatsApp or chat.
              </p>
              <button
                type="button"
                onClick={() => navigate('/create')}
                className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700"
              >
                + New List
              </button>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                You haven&apos;t joined any lists yet
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Open a shared ListSync link to claim a spot on a list.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {activeItems.map((item) => {
            const capacityText = item.capacity === null || item.capacity === undefined ? '∞' : item.capacity;
            const statusBadge = tab === 'joined' ? getEntryStatusBadge(item.myEntry) : null;
            const hasPills = Boolean(
              statusBadge ||
                item.waitlistCount > 0 ||
                (tab === 'created' && item.pendingCount > 0) ||
                item.isLocked ||
                item.allowedDomain ||
                (tab === 'joined' && item.myEntry?.guestName)
            );

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openList(item.slug)}
                className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md active:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-semibold text-slate-900">
                      {item.title}
                    </h2>
                    {tab === 'joined' && !item.isOrganizer ? (
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        Organized by {item.organizerName}
                      </p>
                    ) : null}
                  </div>

                  {statusBadge ? (
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${statusBadge.className}`}
                    >
                      {statusBadge.label}
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-emerald-700 ring-1 ring-inset ring-emerald-200">
                      {item.confirmedCount} / {capacityText}
                    </span>
                  )}
                </div>

                {hasPills ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium">
                    {statusBadge ? (
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 tabular-nums text-slate-700">
                        {item.confirmedCount} / {capacityText} confirmed
                      </span>
                    ) : null}

                    {item.waitlistCount > 0 ? (
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 tabular-nums text-amber-800 ring-1 ring-inset ring-amber-200">
                        {item.waitlistCount} waitlist
                      </span>
                    ) : null}

                    {tab === 'created' && item.pendingCount > 0 ? (
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 tabular-nums text-indigo-700 ring-1 ring-inset ring-indigo-200">
                        {item.pendingCount} pending
                      </span>
                    ) : null}

                    {item.isLocked ? (
                      <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-1 text-rose-700 ring-1 ring-inset ring-rose-200">
                        Locked
                      </span>
                    ) : null}

                    {item.allowedDomain ? (
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-slate-600 ring-1 ring-inset ring-slate-200">
                        @{item.allowedDomain}
                      </span>
                    ) : null}

                    {tab === 'joined' && item.myEntry?.guestName ? (
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700 ring-1 ring-inset ring-indigo-200">
                        +1: {item.myEntry.guestName}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
