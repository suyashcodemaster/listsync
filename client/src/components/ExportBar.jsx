import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function sanitizeDownloadName(title, format) {
  const stem = String(title || 'listsync-export')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 60);
  return `${stem || 'listsync-export'}.${format}`;
}

function parseFilenameFromHeader(headerValue) {
  if (!headerValue) return null;
  const match = headerValue.match(/filename="([^"]+)"/i);
  return match ? match[1] : null;
}

async function copyTextWithFallback(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand for restricted WebViews (e.g. WhatsApp).
    }
  }

  let textarea = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '0';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    textarea.style.fontSize = '16px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (textarea && textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
}

export default function ExportBar({ slug, title }) {
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [fallbackText, setFallbackText] = useState('');

  const copiedTimerRef = useRef(null);
  const fallbackTextareaRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  async function handleCopyWhatsApp() {
    if (busy) return;
    setBusy('whatsapp');
    setError('');
    setCopied(false);

    try {
      const text = await api.exportWhatsApp(slug);
      const ok = await copyTextWithFallback(text);
      if (ok) {
        setFallbackText('');
        setCopied(true);
        if (copiedTimerRef.current) {
          clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = setTimeout(() => setCopied(false), 2500);
      } else {
        setFallbackText(text);
      }
    } catch (err) {
      setError(err?.message || 'Could not copy WhatsApp summary.');
    } finally {
      setBusy(null);
    }
  }

  async function handleDownload(format) {
    if (busy) return;
    setBusy(format);
    setError('');

    try {
      const res = await fetch(api.exportUrl(slug, format), {
        credentials: 'include',
      });
      if (!res.ok) {
        let message = `Export failed (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch {
          // Keep status fallback message.
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const filename =
        parseFilenameFromHeader(res.headers.get('Content-Disposition')) ||
        sanitizeDownloadName(title, format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err?.message || `Could not download ${format.toUpperCase()} export.`);
    } finally {
      setBusy(null);
    }
  }

  function handleSelectFallback() {
    if (!fallbackTextareaRef.current) return;
    fallbackTextareaRef.current.focus();
    fallbackTextareaRef.current.select();
    fallbackTextareaRef.current.setSelectionRange(0, fallbackText.length);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleCopyWhatsApp}
          disabled={Boolean(busy)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold shadow-sm transition sm:flex-none disabled:cursor-not-allowed disabled:opacity-60 ${
            copied
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-indigo-600 text-white hover:bg-indigo-700'
          }`}
        >
          {busy === 'whatsapp' ? 'Preparing…' : copied ? 'Copied!' : 'Copy for WhatsApp'}
        </button>

        <button
          type="button"
          onClick={() => handleDownload('csv')}
          disabled={Boolean(busy)}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === 'csv' ? 'Downloading…' : 'CSV'}
        </button>

        <button
          type="button"
          onClick={() => handleDownload('pdf')}
          disabled={Boolean(busy)}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === 'pdf' ? 'Downloading…' : 'PDF'}
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {fallbackText ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-amber-900">
              Clipboard access was blocked. Select and copy below:
            </p>
            <button
              type="button"
              onClick={() => setFallbackText('')}
              className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Close
            </button>
          </div>
          <textarea
            ref={fallbackTextareaRef}
            readOnly
            rows={6}
            value={fallbackText}
            onFocus={(e) => e.target.select()}
            className="w-full rounded-lg border border-amber-300 bg-white p-2.5 text-base text-slate-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSelectFallback}
            className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100"
          >
            Select All Text
          </button>
        </div>
      ) : null}
    </div>
  );
}
