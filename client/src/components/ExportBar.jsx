import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function fallbackFilename(title, format) {
  const stem = String(title || 'listsync-export')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 60);
  return `${stem || 'listsync-export'}.${format}`;
}

async function copyWithFallback(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand for restricted in-app WebViews.
    }
  }
  const el = document.createElement('textarea');
  try {
    el.value = text;
    el.setAttribute('readonly', '');
    Object.assign(el.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none', fontSize: '16px' });
    document.body.appendChild(el);
    el.focus();
    el.select();
    el.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    el.remove();
  }
}

export default function ExportBar({ slug, title }) {
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [fallbackText, setFallbackText] = useState('');
  const timerRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const handleWhatsApp = async () => {
    if (busy) return;
    setBusy('whatsapp');
    setError('');
    setCopied(false);
    try {
      const text = await api.exportWhatsApp(slug);
      if (await copyWithFallback(text)) {
        setFallbackText('');
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2500);
      } else {
        setFallbackText(text);
      }
    } catch (err) {
      setError(err?.message || 'Could not copy WhatsApp summary.');
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (format) => {
    if (busy) return;
    setBusy(format);
    setError('');
    try {
      const res = await fetch(api.exportUrl(slug, format), { credentials: 'include' });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || `Export failed (${res.status})`);
      }
      const header = res.headers.get('Content-Disposition') || '';
      const filename = header.match(/filename="([^"]+)"/i)?.[1] || fallbackFilename(title, format);
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: filename });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err?.message || `Could not download ${format.toUpperCase()} export.`);
    } finally {
      setBusy(null);
    }
  };

  const selectFallback = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.select();
    el.setSelectionRange(0, fallbackText.length);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleWhatsApp}
          disabled={Boolean(busy)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition sm:flex-none disabled:opacity-60 ${copied ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}
        >
          {busy === 'whatsapp' ? 'Preparing…' : copied ? 'Copied!' : 'Copy for WhatsApp'}
        </button>
        {['csv', 'pdf'].map((fmt) => (
          <button
            key={fmt}
            type="button"
            onClick={() => handleDownload(fmt)}
            disabled={Boolean(busy)}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {busy === fmt ? 'Downloading…' : fmt.toUpperCase()}
          </button>
        ))}
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</div>}

      {fallbackText && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-amber-900">Clipboard access was blocked. Select and copy below:</p>
            <button type="button" onClick={() => setFallbackText('')} className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100">Close</button>
          </div>
          <textarea ref={textareaRef} readOnly rows={6} value={fallbackText} onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-amber-300 bg-white p-2.5 text-base text-slate-900 focus:outline-none" />
          <button type="button" onClick={selectFallback} className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100">
            Select All Text
          </button>
        </div>
      )}
    </div>
  );
}
