import { useRef, useState } from 'react';

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

function makePayloadSignature(displayName, guestName, note) {
  return JSON.stringify({
    displayName: displayName.trim(),
    guestName: guestName.trim() || null,
    note: note.trim() || null,
  });
}

export default function EntryForm({
  mode = 'join',
  initialValues = null,
  allowPlusOne = false,
  defaultDisplayName = '',
  submitting = false,
  error = '',
  onSubmit,
  onCancel,
}) {
  const startDisplayName =
    mode === 'edit' ? (initialValues?.displayName ?? defaultDisplayName ?? '') : (defaultDisplayName ?? '');
  const startGuestName = mode === 'edit' ? (initialValues?.guestName ?? '') : '';
  const startNote = mode === 'edit' ? (initialValues?.note ?? '') : '';

  const [displayName, setDisplayName] = useState(startDisplayName);
  const [guestName, setGuestName] = useState(startGuestName);
  const [note, setNote] = useState(startNote);
  const [localError, setLocalError] = useState('');

  const idempotencyKeyRef = useRef(null);
  const signatureRef = useRef(null);

  if (idempotencyKeyRef.current === null) {
    idempotencyKeyRef.current = createIdempotencyKey();
    signatureRef.current = makePayloadSignature(startDisplayName, startGuestName, startNote);
  }

  function rotateKeyIfChanged(nextDisplay, nextGuest, nextNote) {
    const nextSignature = makePayloadSignature(nextDisplay, nextGuest, nextNote);
    if (nextSignature !== signatureRef.current) {
      signatureRef.current = nextSignature;
      idempotencyKeyRef.current = createIdempotencyKey();
    }
  }

  const hasExistingGuest = Boolean(initialValues?.guestName && initialValues.guestName.trim() !== '');
  const showGuestField = Boolean(allowPlusOne) || hasExistingGuest;
  const visibleError = localError || error;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const trimmedName = displayName.trim();
    const trimmedGuest = guestName.trim();
    const trimmedNote = note.trim();

    if (trimmedName.length < 1 || trimmedName.length > 50) {
      setLocalError('Display name must be between 1 and 50 characters.');
      return;
    }
    if (trimmedGuest.length > 50) {
      setLocalError('Guest name must be at most 50 characters.');
      return;
    }
    if (trimmedNote.length > 30) {
      setLocalError('Note must be at most 30 characters.');
      return;
    }

    setLocalError('');
    await onSubmit(
      {
        displayName: trimmedName,
        guestName: trimmedGuest || null,
        note: trimmedNote || null,
      },
      idempotencyKeyRef.current
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor={`entry-name-${mode}`} className="block text-sm font-medium text-slate-700">
          Your name <span className="text-rose-600">*</span>
        </label>
        <input
          id={`entry-name-${mode}`}
          type="text"
          required
          maxLength={50}
          value={displayName}
          onChange={(e) => {
            const next = e.target.value;
            setDisplayName(next);
            rotateKeyIfChanged(next, guestName, note);
          }}
          placeholder="How your name appears on the list"
          className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      {showGuestField ? (
        <div>
          <label htmlFor={`entry-guest-${mode}`} className="block text-sm font-medium text-slate-700">
            +1 Guest <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id={`entry-guest-${mode}`}
            type="text"
            maxLength={50}
            value={guestName}
            onChange={(e) => {
              const next = e.target.value;
              setGuestName(next);
              rotateKeyIfChanged(displayName, next, note);
            }}
            placeholder="Guest's name (counts as 2 spots)"
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          {!allowPlusOne && hasExistingGuest ? (
            <p className="mt-1 text-xs text-slate-500">
              New +1 guests are disabled on this list. You can keep or clear your current guest.
            </p>
          ) : null}
        </div>
      ) : null}

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`entry-note-${mode}`} className="block text-sm font-medium text-slate-700">
            Short note <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <span className="text-xs tabular-nums text-slate-400">{note.length}/30</span>
        </div>
        <input
          id={`entry-note-${mode}`}
          type="text"
          maxLength={30}
          value={note}
          onChange={(e) => {
            const next = e.target.value;
            setNote(next);
            rotateKeyIfChanged(displayName, guestName, next);
          }}
          placeholder="e.g. Bringing ball, arriving late"
          className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      {visibleError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          {visibleError}
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {mode === 'edit'
            ? submitting
              ? 'Saving…'
              : 'Save Changes'
            : submitting
              ? 'Joining…'
              : 'Join List'}
        </button>
      </div>
    </form>
  );
}
