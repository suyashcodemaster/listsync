import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import AuthGate from './components/AuthGate.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import CreateListPage from './pages/CreateListPage.jsx';
import ListPage from './pages/ListPage.jsx';

const INSTALL_DISMISS_KEY = 'listsync_install_dismissed';

function isStandaloneMode() {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  } catch {
    return false;
  }
}

function isInstallDismissed() {
  try {
    return window.localStorage.getItem(INSTALL_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function isIosSafari() {
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  return isIos && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua);
}

function InstallBanner() {
  const [hidden, setHidden] = useState(() => isStandaloneMode() || isInstallDismissed());
  const [promptEvent, setPromptEvent] = useState(null);
  const [showIosTip, setShowIosTip] = useState(() => isIosSafari());

  useEffect(() => {
    if (hidden) return undefined;
    const onPrompt = (e) => {
      e.preventDefault();
      setPromptEvent(e);
      setShowIosTip(false);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setHidden(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [hidden]);

  const dismiss = () => {
    try { window.localStorage.setItem(INSTALL_DISMISS_KEY, '1'); } catch {}
    setPromptEvent(null);
    setHidden(true);
  };

  const install = async () => {
    if (!promptEvent) return;
    try {
      await promptEvent.prompt();
      if ((await promptEvent.userChoice)?.outcome === 'accepted') setHidden(true);
    } catch {
      // Ignore cancelled or failed prompts.
    } finally {
      setPromptEvent(null);
    }
  };

  if (hidden || (!promptEvent && !showIosTip)) return null;

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-sm text-indigo-950 shadow-sm">
      <img src="/icon.svg" alt="" className="h-9 w-9 shrink-0 rounded-lg" />
      {promptEvent ? (
        <>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">Install ListSync</p>
            <p className="truncate text-xs text-slate-600">Add to your home screen for one-tap access.</p>
          </div>
          <button type="button" onClick={install} className="min-h-[44px] shrink-0 rounded-lg bg-indigo-600 px-3.5 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500">
            Install App
          </button>
        </>
      ) : (
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">Install ListSync</p>
          <p className="mt-0.5 text-xs text-slate-700">
            Tap <span className="rounded bg-white px-1.5 py-0.5 font-medium text-indigo-700 ring-1 ring-indigo-200">Share</span> → <span className="font-medium text-slate-900">Add to Home Screen</span>
          </p>
        </div>
      )}
      <button type="button" onClick={dismiss} aria-label="Dismiss install tip" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-indigo-100 hover:text-slate-700">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}

function parseRoute(pathname) {
  const clean = pathname || '/';
  if (clean === '/') return { name: 'dashboard' };
  if (clean === '/create' || clean === '/create/') return { name: 'create' };
  const match = clean.match(/^\/l\/([^/]+)\/?$/);
  if (!match) return { name: 'notFound' };
  try {
    const slug = decodeURIComponent(match[1]).trim();
    return slug ? { name: 'list', slug } : { name: 'notFound' };
  } catch {
    return { name: 'notFound' };
  }
}

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname || '/');
  const [user, setUser] = useState(null);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const navigate = useCallback((nextPath, { replace = false } = {}) => {
    const target = nextPath || '/';
    if (target !== window.location.pathname) {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', target);
    }
    setPath(target);
    window.scrollTo(0, 0);
  }, []);

  const loadSession = useCallback(async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      const data = await api.getMe();
      setUser(data.user || null);
      setDevAuthEnabled(Boolean(data.devAuthEnabled));
      setGoogleClientId(data.googleClientId || null);
    } catch (err) {
      setAuthError(err?.message || 'Unable to reach ListSync server.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => { loadSession(); }, [loadSession]);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api.logout();
      setUser(null);
    } catch (err) {
      setAuthError(err?.message || 'Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  const handleNavClick = (event, target) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(target);
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-center">
        <div>
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
          <p className="text-sm font-medium text-slate-600">Loading ListSync…</p>
        </div>
      </div>
    );
  }

  if (authError && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Connection error</h1>
          <p className="mt-2 text-sm text-rose-600">{authError}</p>
          <button type="button" onClick={loadSession} className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700">
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate googleClientId={googleClientId} devAuthEnabled={devAuthEnabled} intendedPath={path} onSignedIn={(u) => { setAuthError(''); setUser(u); }} />;
  }

  const route = parseRoute(path);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2">
          <a href="/" onClick={(e) => handleNavClick(e, '/')} className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg pr-2 text-lg font-bold tracking-tight text-slate-900 hover:text-indigo-600">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
            </span>
            <span>ListSync</span>
          </a>
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="min-w-0 text-right">
              <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{user.email}</p>
            </div>
            <button type="button" onClick={handleLogout} disabled={signingOut} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60">
              {signingOut ? 'Signing out…' : 'Sign Out'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-12 pt-4">
        <InstallBanner />
        {authError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{authError}</div>}
        {route.name === 'dashboard' && <DashboardPage user={user} navigate={navigate} />}
        {route.name === 'create' && <CreateListPage user={user} navigate={navigate} />}
        {route.name === 'list' && <ListPage slug={route.slug} user={user} navigate={navigate} />}
        {route.name === 'notFound' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">404</p>
            <h1 className="mt-1 text-xl font-bold text-slate-900">Page not found</h1>
            <p className="mt-2 text-sm text-slate-600">That link does not match a ListSync page.</p>
            <a href="/" onClick={(e) => handleNavClick(e, '/')} className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700">
              Back to My Lists
            </a>
          </section>
        )}
      </main>
    </div>
  );
}
