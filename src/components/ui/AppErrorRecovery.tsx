'use client';

import { useEffect, useState } from 'react';

const CHUNK_RETRY_KEY = 'sarui_chunk_reload_at';
const CHUNK_ERROR_RE =
  /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i;

export interface AppErrorRecoveryProps {
  error: Error & { digest?: string };
  reset?: () => void;
}

export function AppErrorRecovery({ error }: AppErrorRecoveryProps) {
  const [clearing, setClearing] = useState(false);

  const errorName = error?.name || 'Error';
  const errorMessage = error?.message || 'Unknown client exception';
  const errorDigest = error?.digest;

  useEffect(() => {
    console.error('[SaruiMov Client Error]', error);

    if (typeof window === 'undefined') return;
    const combined = `${errorName} ${errorMessage}`;
    if (!CHUNK_ERROR_RE.test(combined)) return;

    try {
      const now = Date.now();
      const lastRetry = Number(sessionStorage.getItem(CHUNK_RETRY_KEY) || '0');
      if (!Number.isFinite(lastRetry) || now - lastRetry > 15_000) {
        sessionStorage.setItem(CHUNK_RETRY_KEY, String(now));
        window.location.reload();
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, [error, errorMessage, errorName]);

  const handleReload = () => {
    try {
      window.location.reload();
    } catch {
      // Ignore reload errors
    }
  };

  const handleClearCacheAndReload = async () => {
    setClearing(true);
    try {
      localStorage.clear();
    } catch {
      // Ignore storage access errors
    }
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access errors
    }
    try {
      if (typeof caches !== 'undefined' && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      // Ignore cache API errors
    }
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.serviceWorker?.getRegistrations
      ) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
    } catch {
      // Ignore service worker errors
    }
    window.location.reload();
  };

  return (
    <div
      role="alert"
      style={{
        minHeight: '100vh',
        backgroundColor: '#09090b',
        color: '#f4f4f5',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
      className="min-h-screen w-full bg-[#09090b] text-zinc-100 flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111114] p-6 sm:p-7 shadow-2xl space-y-5">
        <div className="space-y-1.5">
          <div className="text-xs font-bold uppercase tracking-widest text-rose-500">
            SaruiMov Recovery
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Terjadi Gangguan di Browser
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            Browser mengalami error saat memuat halaman. Coba muat ulang atau
            hapus cache lokal di bawah ini.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/50 p-3.5 font-mono text-[11px] text-zinc-300 break-words space-y-1">
          <div className="text-rose-400 font-semibold">{errorName}</div>
          <div className="text-zinc-300">{errorMessage}</div>
          {errorDigest ? (
            <div className="text-zinc-500">Digest: {errorDigest}</div>
          ) : null}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleReload}
            className="flex-1 rounded-xl bg-white text-black px-4 py-2.5 text-xs sm:text-sm font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Muat Ulang
          </button>
          <button
            type="button"
            disabled={clearing}
            onClick={() => {
              void handleClearCacheAndReload();
            }}
            className="flex-1 rounded-xl border border-white/15 bg-white/5 text-white px-4 py-2.5 text-xs sm:text-sm font-medium hover:bg-white/10 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {clearing
              ? 'Membersihkan Cache...'
              : 'Hapus Cache Lokal & Muat Ulang'}
          </button>
        </div>
      </div>
    </div>
  );
}
