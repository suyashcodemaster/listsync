import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.js';
import EntryForm from '../components/EntryForm.jsx';
import ExportBar from '../components/ExportBar.jsx';

async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea copy for WhatsApp WebView / restricted contexts.
    }
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function getErrorStatus(err) {
  if (err instanceof ApiError) return err.status;
  return err?.status;
}

function getErrorMessage(err, fallback) {
  if (err && typeof err.message === 'string' && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

function BackIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.5 15 7.5 10l5-5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

function LockIcon({ locked }) {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="9" width="12" height="8" rx="2" />
      {locked ? (
        <path d="M7 9V6a3 3 0 0 1 6 0v3" />
      ) : (
        <path d="M7 9V6a3 3 0 0 1 5.7-1.2" />
      )}
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.5 11.5a3.5 3.5 0 0 0 4.95 0l2.12-2.12a3.5 3.5 0 0 0-4.95-4.95L9.4 5.65" />
      <path d="M11.5 8.5a3.5 3.5 0 0 0-4.95 0L4.43 10.62a3.5 3.5 0 0 0 4.95 4.95l1.22-1.22" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 10.5 8 14l7.5-8" />
    </svg>
  );
}

function RosterRow({
  entry,
  numberLabel,
  numberClassName,
  isOrganizer,
  confirmingRemove,
  busy,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove,
}) {
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`mt-0.5 inline-flex min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${numberClassName}`}
          >
            {numberLabel}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-slate-900 break-words">
                {entry.displayName}
              </span>
              {entry.isMine && (
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                  You
                </span>
              )}
              {entry.guestName && (
                <span className="text-sm font-medium text-slate-600 break-words">
                  (+1: {entry.guestName})
                </span>
              )}
            </div>
            {entry.note && (
              <p className="mt-0.5 text-sm text-slate-500 break-words">
                {entry.note}
              </p>
            )}
            {entry.email && (
              <p className="mt-0.5 text-xs text-slate-400 break-all">
                {entry.email}
              </p>
            )}
          </div>
        </div>

        {isOrganizer && (
          <div className="flex shrink-0 items-center gap-2 pl-12 sm:pl-0">
            {confirmingRemove ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onConfirmRemove(entry.id)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-rose-600 px-3.5 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? 'Removing…' : 'Confirm'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelRemove}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onRequestRemove(entry.id)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-sm font-medium text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export default function ListPage({ slug, user, navigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  const [connectionState, setConnectionState] = useState('reconnecting');
  const [showPromotedBanner, setShowPromotedBanner] = useState(false);

  const [joinSubmitting, setJoinSubmitting] = useState(false);
  const [joinError, setJoinError] = useState('');

  const [isEditingEntry, setIsEditingEntry] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const [linkCopied, setLinkCopied] = useState(false);
  const [copyFallbackVisible, setCopyFallbackVisible] = useState(false);
  const [lockUpdating, setLockUpdating] = useState(false);

  const [capacityInput, setCapacityInput] = useState('');
  const [capacityDirty, setCapacityDirty] = useState(false);
  const [capacitySaving, setCapacitySaving] = useState(false);
  const [capacityError, setCapacityError] = useState('');
  const [capacitySaved, setCapacitySaved] = useState(false);

  const [confirmRemoveId, setConfirmRemoveId] = useState(null);
  const [busyEntryId, setBusyEntryId] = useState(null);
  const [reviewingAction, setReviewingAction] = useState(null);

  const mountedRef = useRef(true);
  const slugRef = useRef(slug);
  const requestSeqRef = useRef(0);
  const prevMyStatusRef = useRef(null);
  const copyTimerRef = useRef(null);
  const capacitySavedTimerRef = useRef(null);
  const capacityDirtyRef = useRef(false);
  const currentUserIdRef = useRef(user?.id);

  slugRef.current = slug;
  capacityDirtyRef.current = capacityDirty;
  currentUserIdRef.current = user?.id;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (capacitySavedTimerRef.current) clearTimeout(capacitySavedTimerRef.current);
    };
  }, []);

  const fetchList = useCallback(async ({ silent = false } = {}) => {
    const targetSlug = slug;
    if (!targetSlug) {
      setData(null);
      setLoading(false);
      setNotFound(true);
      return;
    }

    const seq = ++requestSeqRef.current;
    if (!silent) {
      setLoading(true);
      setLoadError('');
      setNotFound(false);
    }

    try {
      const next = await api.getList(targetSlug);
      if (!mountedRef.current || slugRef.current !== targetSlug || seq !== requestSeqRef.current) {
        return;
      }

      const prevStatus = prevMyStatusRef.current;
      const nextStatus = next?.myEntry?.status ?? null;
      if (prevStatus === 'waitlisted' && nextStatus === 'confirmed') {
        setShowPromotedBanner(true);
      }
      prevMyStatusRef.current = nextStatus;

      setData(next);
      setNotFound(false);
      setLoadError('');
      if (!capacityDirtyRef.current) {
        setCapacityInput(
          next?.list?.capacity === null || next?.list?.capacity === undefined
            ? ''
            : String(next.list.capacity)
        );
      }
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== targetSlug || seq !== requestSeqRef.current) {
        return;
      }
      if (getErrorStatus(err) === 404) {
        setData(null);
        setNotFound(true);
        setLoadError('');
      } else if (!silent) {
        setLoadError(getErrorMessage(err, 'Could not load this list. Please try again.'));
      } else {
        setActionError((prev) => prev || getErrorMessage(err, 'Failed to refresh list updates.'));
      }
    } finally {
      if (mountedRef.current && slugRef.current === targetSlug && seq === requestSeqRef.current && !silent) {
        setLoading(false);
      }
    }
  }, [slug]);

  useEffect(() => {
    prevMyStatusRef.current = null;
    setData(null);
    setNotFound(false);
    setLoadError('');
    setActionError('');
    setConnectionState('reconnecting');
    setShowPromotedBanner(false);
    setJoinSubmitting(false);
    setJoinError('');
    setIsEditingEntry(false);
    setEditSubmitting(false);
    setEditError('');
    setConfirmLeave(false);
    setLeaving(false);
    setLinkCopied(false);
    setCopyFallbackVisible(false);
    setLockUpdating(false);
    setCapacityInput('');
    setCapacityDirty(false);
    setCapacitySaving(false);
    setCapacityError('');
    setCapacitySaved(false);
    setConfirmRemoveId(null);
    setBusyEntryId(null);
    setReviewingAction(null);

    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    if (capacitySavedTimerRef.current) clearTimeout(capacitySavedTimerRef.current);

    fetchList({ silent: false });
  }, [slug, fetchList]);

  const loadedSlug = data?.list?.slug ?? null;

  useEffect(() => {
    if (!slug || notFound || loadedSlug !== slug) return undefined;

    let closed = false;
    let hadError = false;

    const es = new EventSource(`/api/lists/${encodeURIComponent(slug)}/events`, {
      withCredentials: true,
    });

    es.onopen = () => {
      if (closed || !mountedRef.current) return;
      setConnectionState('live');
      if (hadError) {
        hadError = false;
        fetchList({ silent: true });
      }
    };

    es.onmessage = (event) => {
      if (closed || !mountedRef.current) return;
      let payload = null;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }

      if (payload?.type === 'list_updated') {
        const currentUserId = currentUserIdRef.current;
        if (
          currentUserId &&
          Array.isArray(payload.promotedUserIds) &&
          payload.promotedUserIds.includes(currentUserId)
        ) {
          setShowPromotedBanner(true);
        }
        fetchList({ silent: true });
      }
    };

    es.onerror = () => {
      if (closed || !mountedRef.current) return;
      hadError = true;
      setConnectionState('reconnecting');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !closed && mountedRef.current) {
        fetchList({ silent: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      closed = true;
      es.close();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [slug, loadedSlug, notFound, fetchList]);

  const list = data?.list ?? null;
  const confirmed = data?.confirmed ?? [];
  const waitlisted = data?.waitlisted ?? [];
  const pending = data?.pending ?? [];
  const myEntry = data?.myEntry ?? null;

  const canModifyMyEntry =
    Boolean(myEntry) &&
    myEntry.status !== 'rejected' &&
    Boolean(list) &&
    (!list.isLocked || list.isOrganizer);

  useEffect(() => {
    if (isEditingEntry && !canModifyMyEntry) {
      setIsEditingEntry(false);
      setEditError('');
    }
    if (confirmLeave && !canModifyMyEntry) {
      setConfirmLeave(false);
    }
  }, [isEditingEntry, confirmLeave, canModifyMyEntry]);

  const shareUrl =
    list && typeof window !== 'undefined' ? `${window.location.origin}/l/${list.slug}` : '';

  const handleBack = () => {
    navigate('/');
  };

  const handleJoinSubmit = async (payload, idempotencyKey) => {
    setJoinError('');
    setActionError('');
    setJoinSubmitting(true);
    try {
      await api.joinList(slug, payload, idempotencyKey);
      if (!mountedRef.current || slugRef.current !== slug) return;
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setJoinError(getErrorMessage(err, 'Could not join this list. Please try again.'));
      if (getErrorStatus(err) === 409 || getErrorStatus(err) === 403) {
        fetchList({ silent: true });
      }
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setJoinSubmitting(false);
      }
    }
  };

  const handleEditSubmit = async (payload) => {
    if (!myEntry) return;
    setEditError('');
    setActionError('');
    setEditSubmitting(true);
    try {
      await api.updateEntry(slug, myEntry.id, payload);
      if (!mountedRef.current || slugRef.current !== slug) return;
      setIsEditingEntry(false);
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setEditError(getErrorMessage(err, 'Could not update your entry. Please try again.'));
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setEditSubmitting(false);
      }
    }
  };

  const handleConfirmLeave = async () => {
    if (!myEntry) return;
    setActionError('');
    setLeaving(true);
    try {
      await api.deleteEntry(slug, myEntry.id);
      if (!mountedRef.current || slugRef.current !== slug) return;
      setConfirmLeave(false);
      setIsEditingEntry(false);
      setEditError('');
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setActionError(getErrorMessage(err, 'Could not leave this list. Please try again.'));
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setLeaving(false);
      }
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    const ok = await copyTextToClipboard(shareUrl);
    if (!mountedRef.current || slugRef.current !== slug) return;
    if (ok) {
      setLinkCopied(true);
      setCopyFallbackVisible(false);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setLinkCopied(false);
      }, 2500);
    } else {
      setLinkCopied(false);
      setCopyFallbackVisible(true);
    }
  };

  const handleToggleLock = async () => {
    if (!list) return;
    setActionError('');
    setLockUpdating(true);
    try {
      await api.updateList(slug, { isLocked: !list.isLocked });
      if (!mountedRef.current || slugRef.current !== slug) return;
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setActionError(getErrorMessage(err, 'Could not update lock status. Please try again.'));
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setLockUpdating(false);
      }
    }
  };

  const handleCapacitySave = async (event) => {
    event.preventDefault();
    setCapacityError('');
    setCapacitySaved(false);
    setActionError('');

    const trimmed = capacityInput.trim();
    let parsedCapacity = null;
    if (trimmed !== '') {
      if (!/^\d+$/.test(trimmed)) {
        setCapacityError('Enter a whole number between 1 and 10000, or leave blank for unlimited.');
        return;
      }
      const num = Number(trimmed);
      if (!Number.isInteger(num) || num < 1 || num > 10000) {
        setCapacityError('Capacity must be between 1 and 10000, or blank for unlimited.');
        return;
      }
      parsedCapacity = num;
    }

    setCapacitySaving(true);
    try {
      await api.updateList(slug, { capacity: parsedCapacity });
      if (!mountedRef.current || slugRef.current !== slug) return;
      capacityDirtyRef.current = false;
      setCapacityDirty(false);
      setCapacityInput(parsedCapacity === null ? '' : String(parsedCapacity));
      setCapacitySaved(true);
      if (capacitySavedTimerRef.current) clearTimeout(capacitySavedTimerRef.current);
      capacitySavedTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCapacitySaved(false);
      }, 2500);
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setCapacityError(getErrorMessage(err, 'Could not update capacity. Please try again.'));
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setCapacitySaving(false);
      }
    }
  };

  const handleRemoveEntry = async (entryId) => {
    setActionError('');
    setBusyEntryId(entryId);
    try {
      await api.deleteEntry(slug, entryId);
      if (!mountedRef.current || slugRef.current !== slug) return;
      setConfirmRemoveId(null);
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setActionError(getErrorMessage(err, 'Could not remove this entry. Please try again.'));
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setBusyEntryId(null);
      }
    }
  };

  const handleReviewEntry = async (entryId, decision) => {
    setActionError('');
    setReviewingAction({ id: entryId, decision });
    try {
      await api.reviewEntry(slug, entryId, decision);
      if (!mountedRef.current || slugRef.current !== slug) return;
      await fetchList({ silent: true });
    } catch (err) {
      if (!mountedRef.current || slugRef.current !== slug) return;
      setActionError(
        getErrorMessage(err, `Could not ${decision} this request. Please try again.`)
      );
    } finally {
      if (mountedRef.current && slugRef.current === slug) {
        setReviewingAction(null);
      }
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-11 w-32 animate-pulse rounded-xl bg-slate-200" />
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="h-7 w-2/3 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
          <div className="flex gap-2">
            <div className="h-8 w-28 animate-pulse rounded-full bg-slate-100" />
            <div className="h-8 w-24 animate-pulse rounded-full bg-slate-100" />
          </div>
        </div>
        <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white shadow-sm" />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="py-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
          <h1 className="text-xl font-bold text-slate-900">List not found</h1>
          <p className="mt-2 text-sm text-slate-600">
            This list link may be invalid or no longer available.
          </p>
          <button
            type="button"
            onClick={handleBack}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            <BackIcon />
            Back to My Lists
          </button>
        </div>
      </div>
    );
  }

  if (loadError || !list) {
    return (
      <div className="py-4">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm sm:p-8">
          <h1 className="text-xl font-bold text-slate-900">Unable to load list</h1>
          <p className="mt-2 text-sm text-rose-700" role="alert">
            {loadError || 'Something went wrong while loading this list.'}
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => fetchList({ silent: false })}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <BackIcon />
              Back to My Lists
            </button>
          </div>
        </div>
      </div>
    );
  }

  const capacityLabel = list.capacity === null ? '∞' : String(list.capacity);
  const progressPercent =
    list.capacity && list.capacity > 0
      ? Math.min(100, Math.round((list.confirmedCount / list.capacity) * 100))
      : null;
  const isFull = list.capacity !== null && list.confirmedCount >= list.capacity;

  const statusMeta = myEntry
    ? {
        confirmed: {
          title: 'Confirmed',
          subtitle: "You're on the list!",
          container: 'border-emerald-200 bg-emerald-50',
          titleText: 'text-emerald-900',
          subText: 'text-emerald-700',
          dot: 'bg-emerald-500',
        },
        waitlisted: {
          title: `#${myEntry.waitlistPosition ?? '?'} on waitlist`,
          subtitle: "You'll be promoted automatically if a spot opens up.",
          container: 'border-amber-200 bg-amber-50',
          titleText: 'text-amber-900',
          subText: 'text-amber-800',
          dot: 'bg-amber-500',
        },
        pending: {
          title: 'Pending approval',
          subtitle: 'Waiting for the organizer to review your request.',
          container: 'border-amber-200 bg-amber-50',
          titleText: 'text-amber-900',
          subText: 'text-amber-800',
          dot: 'bg-amber-500',
        },
        rejected: {
          title: 'Declined',
          subtitle: 'Your request to join this list was declined by the organizer.',
          container: 'border-rose-200 bg-rose-50',
          titleText: 'text-rose-900',
          subText: 'text-rose-700',
          dot: 'bg-rose-500',
        },
      }[myEntry.status]
    : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex min-h-[44px] -ml-2 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-indigo-700 transition hover:bg-indigo-50"
          >
            <BackIcon />
            Back to My Lists
          </button>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              connectionState === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-700'
            }`}
            aria-live="polite"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connectionState === 'live'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500 animate-pulse'
              }`}
            />
            {connectionState === 'live' ? 'Live' : 'Reconnecting…'}
          </span>
        </div>

        <div className="mt-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 break-words">
            {list.title}
          </h1>
          {list.description && (
            <p className="mt-1.5 whitespace-pre-line text-sm text-slate-600 break-words">
              {list.description}
            </p>
          )}
          <p className="mt-2 text-xs font-medium text-slate-500">
            Organized by {list.organizerName}
            {list.isOrganizer ? ' (You)' : ''}
          </p>
        </div>

        {/* Headcount & waitlist stats */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 tabular-nums">
                Confirmed: {list.confirmedCount} / {capacityLabel}
              </span>
              {isFull && (
                <span className="text-xs font-semibold text-amber-700">Full</span>
              )}
            </div>
            {progressPercent !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isFull ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 sm:min-w-[8rem] sm:flex-col sm:justify-center sm:text-center">
            <span className="text-xs font-medium text-slate-500">Waitlist</span>
            <span className="text-sm font-bold text-slate-900 tabular-nums">
              {list.waitlistCount}
            </span>
          </div>
        </div>

        {/* Badges */}
        {(list.isLocked || list.requireApproval || list.allowPlusOne || list.allowedDomain) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {list.isLocked && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                <LockIcon locked />
                Locked
              </span>
            )}
            {list.requireApproval && (
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                Approval Required
              </span>
            )}
            {list.allowPlusOne && (
              <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                +1 Allowed
              </span>
            )}
            {list.allowedDomain && (
              <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 break-all">
                @{list.allowedDomain} only
              </span>
            )}
          </div>
        )}
      </header>

      {/* Promotion banner */}
      {showPromotedBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-emerald-900 shadow-sm"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <CheckIcon />
            </span>
            <p className="text-sm font-semibold">
              You&apos;re off the waitlist and confirmed!
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPromotedBanner(false)}
            aria-label="Dismiss promotion notice"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-emerald-700 transition hover:bg-emerald-100"
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {/* General action error */}
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span className="min-w-0 break-words">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-rose-700 transition hover:bg-rose-100"
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {/* User status / Join card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        {myEntry ? (
          <div className="space-y-4">
            <div className={`rounded-xl border px-4 py-3 ${statusMeta.container}`}>
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusMeta.dot}`} />
                <h2 className={`text-base font-bold ${statusMeta.titleText}`}>
                  {statusMeta.title}
                </h2>
              </div>
              <p className={`mt-1 text-sm ${statusMeta.subText}`}>
                {statusMeta.subtitle}
              </p>
            </div>

            {isEditingEntry ? (
              <div>
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  Edit your entry
                </h3>
                <EntryForm
                  mode="edit"
                  initialValues={{
                    displayName: myEntry.displayName,
                    guestName: myEntry.guestName ?? '',
                    note: myEntry.note ?? '',
                  }}
                  allowPlusOne={list.allowPlusOne}
                  defaultDisplayName={user?.name || ''}
                  submitting={editSubmitting}
                  error={editError}
                  onSubmit={handleEditSubmit}
                  onCancel={() => {
                    setIsEditingEntry(false);
                    setEditError('');
                  }}
                />
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Your entry
                  </p>
                  <p className="mt-1 text-base font-semibold text-slate-900 break-words">
                    {myEntry.displayName}
                    {myEntry.guestName ? (
                      <span className="font-normal text-slate-600">
                        {' '}
                        (+1: {myEntry.guestName})
                      </span>
                    ) : null}
                  </p>
                  {myEntry.note && (
                    <p className="mt-1 text-sm text-slate-600 break-words">
                      {myEntry.note}
                    </p>
                  )}
                </div>

                {canModifyMyEntry ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {confirmLeave ? (
                      <div className="flex w-full flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm font-medium text-rose-900">
                          Leave this list? Your spot will be given up.
                        </p>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            disabled={leaving}
                            onClick={handleConfirmLeave}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {leaving ? 'Leaving…' : 'Yes, leave'}
                          </button>
                          <button
                            type="button"
                            disabled={leaving}
                            onClick={() => setConfirmLeave(false)}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditError('');
                            setIsEditingEntry(true);
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-4 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLeave(true)}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
                        >
                          Leave
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  myEntry.status !== 'rejected' &&
                  list.isLocked &&
                  !list.isOrganizer && (
                    <p className="text-sm text-slate-500">
                      This list is locked. Editing and leaving are currently paused.
                    </p>
                  )
                )}
              </>
            )}
          </div>
        ) : !list.domainAllowed ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="text-base font-bold text-amber-900">
              Domain restricted
            </h2>
            <p className="mt-1.5 text-sm text-amber-800 break-words">
              Only{' '}
              <span className="font-semibold">@{list.allowedDomain}</span>{' '}
              accounts can join this list. You&apos;re signed in as{' '}
              <span className="font-semibold break-all">
                {user?.email || 'your current account'}
              </span>
              .
            </p>
          </div>
        ) : list.isLocked && !list.isOrganizer ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="flex items-center gap-2 text-rose-900">
              <LockIcon locked />
              <h2 className="text-base font-bold">This list is locked</h2>
            </div>
            <p className="mt-1.5 text-sm text-rose-700">
              The organizer has closed this list to new sign-ups right now.
            </p>
          </div>
        ) : (
          <div>
            <h2 className="text-lg font-bold text-slate-900">Join this list</h2>
            {list.requireApproval && !list.isOrganizer ? (
              <p className="mt-1 text-sm text-amber-700">
                Requests require organizer approval before confirmation.
              </p>
            ) : isFull ? (
              <p className="mt-1 text-sm text-amber-700">
                This list is currently full — new sign-ups are placed on the waitlist.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-500">
                Reserve your spot below. Updates sync in real time.
              </p>
            )}
            <div className="mt-4">
              <EntryForm
                mode="join"
                allowPlusOne={list.allowPlusOne}
                defaultDisplayName={user?.name || ''}
                submitting={joinSubmitting}
                error={joinError}
                onSubmit={handleJoinSubmit}
              />
            </div>
          </div>
        )}
      </section>

      {/* Organizer Controls */}
      {list.isOrganizer && (
        <section className="space-y-5 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              Organizer Controls
            </h2>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
              Organizer
            </span>
          </div>

          {/* Share & Lock actions */}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${
                linkCopied
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-indigo-600 text-white hover:bg-indigo-700'
              }`}
            >
              {linkCopied ? <CheckIcon /> : <LinkIcon />}
              {linkCopied ? 'Link copied!' : 'Copy Share Link'}
            </button>

            <button
              type="button"
              disabled={lockUpdating}
              onClick={handleToggleLock}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                list.isLocked
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-rose-300 bg-white text-rose-700 hover:bg-rose-50'
              }`}
            >
              <LockIcon locked={!list.isLocked} />
              {lockUpdating
                ? 'Updating…'
                : list.isLocked
                  ? 'Unlock List'
                  : 'Lock List'}
            </button>
          </div>

          {copyFallbackVisible && shareUrl && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <label
                htmlFor="share-link-fallback"
                className="block text-xs font-semibold text-amber-900"
              >
                Copy this link manually:
              </label>
              <input
                id="share-link-fallback"
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.target.select()}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-amber-300 bg-white px-3 text-sm text-slate-800"
              />
            </div>
          )}

          {/* Inline Capacity editor */}
          <form
            onSubmit={handleCapacitySave}
            className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
          >
            <label
              htmlFor="list-capacity-input"
              className="block text-sm font-semibold text-slate-900"
            >
              Capacity
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="list-capacity-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={10000}
                step={1}
                placeholder="Unlimited"
                value={capacityInput}
                onChange={(e) => {
                  capacityDirtyRef.current = true;
                  setCapacityDirty(true);
                  setCapacityInput(e.target.value);
                  setCapacityError('');
                  setCapacitySaved(false);
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:flex-1"
              />
              <button
                type="submit"
                disabled={capacitySaving}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {capacitySaving ? 'Saving…' : 'Save'}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Leave blank for unlimited (1–10,000 max). Raising capacity promotes eligible waitlisted entries; lowering keeps existing confirmed spots intact.
            </p>
            {capacityError && (
              <p className="mt-1.5 text-xs font-medium text-rose-700" role="alert">
                {capacityError}
              </p>
            )}
            {capacitySaved && (
              <p className="mt-1.5 text-xs font-semibold text-emerald-700" role="status">
                Capacity updated.
              </p>
            )}
          </form>

          {/* Pending Approvals queue */}
          {pending.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-200 bg-white">
              <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50 px-4 py-3">
                <h3 className="text-sm font-bold text-amber-950">
                  Pending Approvals
                </h3>
                <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                  {pending.length}
                </span>
              </div>
              <ul className="divide-y divide-slate-100">
                {pending.map((entry) => {
                  const isBusy = reviewingAction?.id === entry.id;
                  return (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 break-words">
                          {entry.displayName}
                          {entry.guestName ? (
                            <span className="font-normal text-slate-600">
                              {' '}
                              (+1: {entry.guestName})
                            </span>
                          ) : null}
                        </p>
                        {entry.note && (
                          <p className="mt-0.5 text-sm text-slate-500 break-words">
                            {entry.note}
                          </p>
                        )}
                        {entry.email && (
                          <p className="mt-0.5 text-xs text-slate-400 break-all">
                            {entry.email}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewEntry(entry.id, 'approve')}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
                        >
                          {isBusy && reviewingAction.decision === 'approve'
                            ? 'Approving…'
                            : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewEntry(entry.id, 'reject')}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
                        >
                          {isBusy && reviewingAction.decision === 'reject'
                            ? 'Rejecting…'
                            : 'Reject'}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Export toolbar */}
          <div className="border-t border-indigo-200/70 pt-4">
            <h3 className="mb-2.5 text-sm font-semibold text-slate-800">
              Export List
            </h3>
            <ExportBar slug={list.slug} title={list.title} />
          </div>
        </section>
      )}

      {/* Confirmed Roster */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">Confirmed</h2>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200 tabular-nums">
              {list.confirmedCount} / {capacityLabel}
            </span>
          </div>
          {confirmed.length > 0 && confirmed.length !== list.confirmedCount && (
            <span className="text-xs font-medium text-slate-500">
              {confirmed.length} {confirmed.length === 1 ? 'entry' : 'entries'}
            </span>
          )}
        </div>

        {confirmed.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            No one is confirmed yet.
          </div>
        ) : (
          <ol className="divide-y divide-slate-100">
            {confirmed.map((entry, index) => (
              <RosterRow
                key={entry.id}
                entry={entry}
                numberLabel={`${index + 1}`}
                numberClassName="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                isOrganizer={list.isOrganizer}
                confirmingRemove={confirmRemoveId === entry.id}
                busy={busyEntryId === entry.id}
                onRequestRemove={(id) => setConfirmRemoveId(id)}
                onCancelRemove={() => setConfirmRemoveId(null)}
                onConfirmRemove={handleRemoveEntry}
              />
            ))}
          </ol>
        )}
      </section>

      {/* Waitlist Roster */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">Waitlist</h2>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-200 tabular-nums">
              {waitlisted.length}
            </span>
          </div>
        </div>

        {waitlisted.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            Waitlist is empty.
          </div>
        ) : (
          <ol className="divide-y divide-slate-100">
            {waitlisted.map((entry, index) => (
              <RosterRow
                key={entry.id}
                entry={entry}
                numberLabel={`#${entry.waitlistPosition ?? index + 1}`}
                numberClassName="bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200"
                isOrganizer={list.isOrganizer}
                confirmingRemove={confirmRemoveId === entry.id}
                busy={busyEntryId === entry.id}
                onRequestRemove={(id) => setConfirmRemoveId(id)}
                onCancelRemove={() => setConfirmRemoveId(null)}
                onConfirmRemove={handleRemoveEntry}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
