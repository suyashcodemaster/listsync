import { useState } from 'react';
import { api } from '../api.js';

const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const inputCls = 'mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';

function normalizeDomain(raw) {
  const cleaned = raw.trim().replace(/^@+/, '').trim().toLowerCase();
  if (!cleaned) return { value: null };
  const labels = cleaned.split('.');
  if (cleaned.length > 253 || /[\s@]/.test(cleaned) || labels.length < 2 || labels.some((l) => !DOMAIN_LABEL_RE.test(l))) {
    return { error: 'Enter a valid email domain (for example, company.com).' };
  }
  return { value: cleaned };
}

export default function CreateListPage({ navigate }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('');
  const [allowedDomain, setAllowedDomain] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);
  const [allowPlusOne, setAllowPlusOne] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();
    if (trimmedTitle.length < 2 || trimmedTitle.length > 80) return setError('Title must be between 2 and 80 characters.');
    if (trimmedDesc.length > 500) return setError('Description must be at most 500 characters.');

    let parsedCap = null;
    const rawCap = capacity.trim();
    if (rawCap !== '') {
      const n = Number(rawCap);
      if (!/^\d+$/.test(rawCap) || !Number.isInteger(n) || n < 1 || n > 10000) {
        return setError('Capacity must be a whole number between 1 and 10000.');
      }
      parsedCap = n;
    }

    const domain = normalizeDomain(allowedDomain);
    if (domain.error) return setError(domain.error);

    setSubmitting(true);
    setError('');
    try {
      const res = await api.createList({
        title: trimmedTitle,
        description: trimmedDesc,
        capacity: parsedCap,
        allowedDomain: domain.value,
        requireApproval,
        allowPlusOne,
      });
      navigate(`/l/${encodeURIComponent(res.list.slug)}`);
    } catch (err) {
      setError(err?.message || 'Could not create list. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <section className="mx-auto max-w-xl space-y-4">
      <button type="button" onClick={() => navigate('/')} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg pr-3 text-sm font-medium text-slate-600 hover:text-indigo-600">
        <span aria-hidden="true">←</span>
        <span>Back to My Lists</span>
      </button>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Create a new list</h1>
        <p className="mt-1 text-sm text-slate-500">Set capacity and rules now. You can adjust them or lock the list anytime.</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="list-title" className="block text-sm font-medium text-slate-700">Title <span className="text-rose-600">*</span></label>
            <input id="list-title" type="text" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Saturday 5-a-side Football" className={inputCls} />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="list-description" className="block text-sm font-medium text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span></label>
              <span className="text-xs tabular-nums text-slate-400">{description.length}/500</span>
            </div>
            <textarea id="list-description" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Time, venue, what to bring…" className={`${inputCls} py-2.5`} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="list-capacity" className="block text-sm font-medium text-slate-700">Capacity <span className="font-normal text-slate-400">(optional)</span></label>
              <input id="list-capacity" type="number" inputMode="numeric" min={1} max={10000} step={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Unlimited" className={inputCls} />
              <p className="mt-1 text-xs text-slate-500">Leave blank for unlimited spots.</p>
            </div>
            <div>
              <label htmlFor="list-domain" className="block text-sm font-medium text-slate-700">Allowed domain <span className="font-normal text-slate-400">(optional)</span></label>
              <input id="list-domain" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={allowedDomain} onChange={(e) => setAllowedDomain(e.target.value)} placeholder="company.com" className={inputCls} />
              <p className="mt-1 text-xs text-slate-500">Restrict sign-ups to one email domain.</p>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {[
              [requireApproval, setRequireApproval, 'Require approval', 'New sign-ups wait in a pending queue until you approve them.'],
              [allowPlusOne, setAllowPlusOne, 'Allow +1 guests', 'Participants can add one guest (counts as 2 spots toward capacity).'],
            ].map(([checked, setter, label, hint]) => (
              <label key={label} className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg p-1.5">
                <input type="checkbox" checked={checked} onChange={(e) => setter(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                <span>
                  <span className="block text-sm font-medium text-slate-900">{label}</span>
                  <span className="block text-xs text-slate-500">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{error}</div>}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => navigate('/')} disabled={submitting} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={submitting} className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60">
              {submitting ? 'Creating…' : 'Create List'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
