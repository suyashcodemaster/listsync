import { useRef, useState } from 'react';

const makeKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;

const makeSignature = (displayName, guestName, note) =>
  JSON.stringify([displayName.trim(), guestName.trim() || null, note.trim() || null]);

const inputCls = 'mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';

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
  const startName = mode === 'edit' ? (initialValues?.displayName ?? defaultDisplayName ?? '') : (defaultDisplayName ?? '');
  const startGuest = mode === 'edit' ? (initialValues?.guestName ?? '') : '';
  const startNote = mode === 'edit' ? (initialValues?.note ?? '') : '';

  const [displayName, setDisplayName] = useState(startName);
  const [guestName, setGuestName] = useState(startGuest);
  const [note, setNote] = useState(startNote);
  const [localError, setLocalError] = useState('');

  // Keep one idempotency key per distinct set of field values so retries are safe.
  const keyRef = useRef(null);
  const sigRef = useRef(null);
  if (keyRef.current === null) {
    keyRef.current = makeKey();
    sigRef.current = makeSignature(startName, startGuest, startNote);
  }

  const updateField = (nextName, nextGuest, nextNote) => {
    const nextSig = makeSignature(nextName, nextGuest, nextNote);
    if (nextSig !== sigRef.current) {
      sigRef.current = nextSig;
      keyRef.current = makeKey();
    }
    setDisplayName(nextName);
    setGuestName(nextGuest);
    setNote(nextNote);
  };

  const hasExistingGuest = Boolean(initialValues?.guestName?.trim());
  const showGuest = Boolean(allowPlusOne) || hasExistingGuest;
  const visibleError = localError || error;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const d = displayName.trim();
    const g = guestName.trim();
    const n = note.trim();

    if (d.length < 1 || d.length > 50) return setLocalError('Display name must be between 1 and 50 characters.');
    if (g.length > 50) return setLocalError('Guest name must be at most 50 characters.');
    if (n.length > 30) return setLocalError('Note must be at most 30 characters.');

    setLocalError('');
    await onSubmit({ displayName: d, guestName: g || null, note: n || null }, keyRef.current);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor={`entry-name-${mode}`} className="block text-sm font-medium text-slate-700">
          Your name <span className="text-rose-600">*</span>
        </label>
        <input id={`entry-name-${mode}`} type="text" required maxLength={50} value={displayName} onChange={(e) => updateField(e.target.value, guestName, note)} placeholder="How your name appears on the list" className={inputCls} />
      </div>

      {showGuest && (
        <div>
          <label htmlFor={`entry-guest-${mode}`} className="block text-sm font-medium text-slate-700">
            +1 Guest <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input id={`entry-guest-${mode}`} type="text" maxLength={50} value={guestName} onChange={(e) => updateField(displayName, e.target.value, note)} placeholder="Guest's name (counts as 2 spots)" className={inputCls} />
          {!allowPlusOne && hasExistingGuest && (
            <p className="mt-1 text-xs text-slate-500">New +1 guests are disabled on this list. You can keep or clear your current guest.</p>
          )}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`entry-note-${mode}`} className="block text-sm font-medium text-slate-700">
            Short note <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <span className="text-xs tabular-nums text-slate-400">{note.length}/30</span>
        </div>
        <input id={`entry-note-${mode}`} type="text" maxLength={30} value={note} onChange={(e) => updateField(displayName, guestName, e.target.value)} placeholder="e.g. Bringing ball, arriving late" className={inputCls} />
      </div>

      {visibleError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{visibleError}</div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={submitting} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            Cancel
          </button>
        )}
        <button type="submit" disabled={submitting} className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60">
          {mode === 'edit' ? (submitting ? 'Saving…' : 'Save Changes') : (submitting ? 'Joining…' : 'Join List')}
        </button>
      </div>
    </form>
  );
}
