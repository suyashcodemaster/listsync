import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const DEV_PRESETS = [
  { label: 'Organizer', email: 'organizer@example.com', name: 'Organizer' },
  { label: 'Alice', email: 'alice@example.com', name: 'Alice' },
  { label: 'Bob', email: 'bob@other.com', name: 'Bob' },
];

const inputCls = 'mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';

export default function AuthGate({ googleClientId, devAuthEnabled, intendedPath, onSignedIn }) {
  const googleBtnRef = useRef(null);
  const onSignedInRef = useRef(onSignedIn);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [gisStatus, setGisStatus] = useState(googleClientId ? 'loading' : 'idle');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');

  useEffect(() => { onSignedInRef.current = onSignedIn; }, [onSignedIn]);

  useEffect(() => {
    if (!googleClientId) {
      setGisStatus('idle');
      return undefined;
    }

    let cancelled = false;
    let timer = null;
    let attempts = 0;
    setGisStatus('loading');

    const renderButton = () => {
      const gis = window.google?.accounts?.id;
      const el = googleBtnRef.current;
      if (!gis || !el) return false;
      try {
        gis.initialize({
          client_id: googleClientId,
          callback: async (res) => {
            if (!res?.credential) return setError('Google did not return a sign-in credential.');
            setSubmitting(true);
            setError('');
            try {
              const data = await api.loginGoogle(res.credential);
              onSignedInRef.current?.(data.user);
            } catch (err) {
              setError(err.message || 'Google sign-in failed.');
            } finally {
              setSubmitting(false);
            }
          },
        });
        el.innerHTML = '';
        gis.renderButton(el, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          text: 'continue_with',
          shape: 'rectangular',
          width: Math.min(320, Math.max(220, el.clientWidth || 300)),
        });
        if (!cancelled) setGisStatus('ready');
      } catch {
        if (!cancelled) setGisStatus('error');
      }
      return true;
    };

    if (!renderButton()) {
      timer = window.setInterval(() => {
        if (cancelled) return;
        attempts += 1;
        if (renderButton() || attempts >= 50) {
          window.clearInterval(timer);
          if (attempts >= 50 && !window.google?.accounts?.id) setGisStatus('error');
        }
      }, 150);
    }

    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [googleClientId]);

  const handleDevLogin = async (targetEmail, targetName) => {
    setSubmitting(true);
    setError('');
    try {
      const data = await api.devLogin(targetEmail, targetName);
      onSignedIn?.(data.user);
    } catch (err) {
      setError(err.message || 'Dev sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomSubmit = (e) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return setError('Please enter an email address.');
    handleDevLogin(trimmed, name.trim());
  };

  const isSharedList = typeof intendedPath === 'string' && intendedPath.startsWith('/l/');

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img src="/icon.svg" alt="ListSync" className="h-14 w-14 rounded-2xl shadow-sm" />
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">ListSync</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Create shared sign-up lists and automatic waitlists for sports games, events, and group plans.
          </p>
        </div>

        <ul className="mt-5 space-y-1.5 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <li>• Real-time capacity tracking with automatic FIFO waitlist promotion and optional +1 guests.</li>
          <li>• Organizer controls for email-domain restrictions, approvals, and locking lists.</li>
          <li>• One-tap share links plus WhatsApp, CSV, and PDF exports (emails stay hidden from other members).</li>
        </ul>

        {isSharedList && (
          <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-center text-sm font-medium text-indigo-800">
            Sign in to open the shared list
          </div>
        )}

        {error && (
          <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
        )}

        {googleClientId && (
          <div className="mt-6">
            <div ref={googleBtnRef} className="flex min-h-[44px] w-full items-center justify-center" />
            {gisStatus === 'loading' && <p className="mt-2 text-center text-xs text-slate-500">Loading Google Sign-In...</p>}
            {gisStatus === 'error' && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
                Google Sign-In could not load. Check your connection or allow <span className="font-medium">accounts.google.com</span>.
              </p>
            )}
            {submitting && <p className="mt-2 text-center text-xs font-medium text-indigo-600">Signing you in...</p>}
          </div>
        )}

        {googleClientId && devAuthEnabled && (
          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium uppercase tracking-wide text-slate-400">or</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>
        )}

        {devAuthEnabled && (
          <section aria-label="Dev Mode Quick Login" className={googleClientId ? '' : 'mt-6'}>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Dev Mode Quick Login</h2>
                <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-900">Dev only</span>
              </div>
              <div className="mt-3 grid gap-2">
                {DEV_PRESETS.map((p) => (
                  <button
                    key={p.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDevLogin(p.email, p.name)}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-left text-sm transition hover:border-indigo-300 hover:bg-indigo-50/50 disabled:opacity-60"
                  >
                    <span className="font-medium text-slate-900">{p.label}</span>
                    <span className="truncate text-xs text-slate-500">{p.email}</span>
                  </button>
                ))}
              </div>
              <form onSubmit={handleCustomSubmit} className="mt-4 space-y-2.5 border-t border-amber-200/80 pt-3.5">
                <div>
                  <label htmlFor="dev-email" className="block text-xs font-medium text-slate-700">Custom email</label>
                  <input id="dev-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className={inputCls} />
                </div>
                <div>
                  <label htmlFor="dev-name" className="block text-xs font-medium text-slate-700">Name <span className="font-normal text-slate-500">(optional)</span></label>
                  <input id="dev-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" autoComplete="name" className={inputCls} />
                </div>
                <button type="submit" disabled={submitting} className="flex min-h-[44px] w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60">
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            </div>
          </section>
        )}

        {!googleClientId && !devAuthEnabled && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Sign-in is not configured</p>
            <p className="mt-1 text-amber-800">
              Add <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">GOOGLE_CLIENT_ID</code> to <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">.env</code> (or set <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">DEV_AUTH_BYPASS=true</code> locally), then restart the server.
            </p>
          </div>
        )}

        <footer className="mt-6 flex items-center justify-center gap-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <a href="/privacy.html" className="hover:text-indigo-600 hover:underline">Privacy Policy</a>
          <span aria-hidden="true">·</span>
          <a href="/terms.html" className="hover:text-indigo-600 hover:underline">Terms of Service</a>
        </footer>
      </div>
    </div>
  );
}
