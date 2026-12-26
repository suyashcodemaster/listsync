import { useEffect, useState } from 'react';

const DISMISS_KEY = 'listsync_install_dismissed';

function isStandaloneMode() {
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  } catch {
    return false;
  }
}

function isDismissed() {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function isIosSafariBrowser() {
  const ua = window.navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1);
  if (!isIos) {
    return false;
  }
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua);
  return /Safari/.test(ua) && !isOtherBrowser;
}

export default function InstallBanner() {
  const [hidden, setHidden] = useState(
    () => isStandaloneMode() || isDismissed()
  );
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showIosTip, setShowIosTip] = useState(() => isIosSafariBrowser());

  useEffect(() => {
    if (hidden) {
      return undefined;
    }

    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
      setShowIosTip(false);
    };

    const handleAppInstalled = () => {
      setInstallPrompt(null);
      setHidden(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [hidden]);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors in private or restricted webviews.
    }
    setInstallPrompt(null);
    setHidden(true);
  };

  const handleInstall = async () => {
    if (!installPrompt) {
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setHidden(true);
      }
    } catch {
      // Ignore cancelled or failed prompts.
    } finally {
      setInstallPrompt(null);
    }
  };

  if (hidden || (!installPrompt && !showIosTip)) {
    return null;
  }

  return (
    <div className="mb-4">
      <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-sm text-indigo-950 shadow-sm">
        <img
          src="/icon.svg"
          alt=""
          className="h-9 w-9 shrink-0 rounded-lg"
        />

        {installPrompt ? (
          <>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">Install ListSync</p>
              <p className="truncate text-xs text-slate-600">
                Add to your home screen for one-tap access.
              </p>
            </div>
            <button
              type="button"
              onClick={handleInstall}
              className="min-h-[44px] shrink-0 rounded-lg bg-indigo-600 px-3.5 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              Install App
            </button>
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">Install ListSync</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-700">
              <span>Tap</span>
              <span className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 font-medium text-indigo-700 ring-1 ring-indigo-200">
                Share
                <svg
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v12" />
                  <path d="m7 8 5-5 5 5" />
                  <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
                </svg>
              </span>
              <span aria-hidden="true">-&gt;</span>
              <span className="font-medium text-slate-900">Add to Home Screen</span>
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install tip"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-indigo-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <svg
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
