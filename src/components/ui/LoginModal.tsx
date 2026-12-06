'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  User,
  X,
} from 'lucide-react';
import type { AuthUser } from './AuthUserTypes';

interface LoginModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onSuccess?: (user: AuthUser) => void;
  /** Render inside an existing player instead of using a fullscreen backdrop. */
  inline?: boolean;
  initialMessage?: string | null;
}

type Feedback = { kind: 'error' | 'success'; message: string } | null;

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  inline = false,
  initialMessage = null,
}) => {
  const headingId = useId();
  const usernameId = useId();
  const passwordId = useId();
  const feedbackId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);

  const [mounted, setMounted] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(
    initialMessage ? { kind: 'error', message: initialMessage } : null
  );

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (initialMessage) {
      setFeedback({ kind: 'error', message: initialMessage });
    }
  }, [initialMessage]);

  useEffect(() => {
    if (!isOpen) requestRef.current?.abort();
    return () => requestRef.current?.abort();
  }, [isOpen]);

  useEffect(() => {
    if (!mounted || !isOpen || inline) return;

    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = 'hidden';

    const focusFrame = requestAnimationFrame(() => panelRef.current?.focus());

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onClose) {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [inline, isOpen, mounted, onClose]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setFeedback({ kind: 'error', message: 'Please enter your username and password.' });
      return;
    }

    setBusy(true);
    setFeedback(null);

    const controller = new AbortController();
    requestRef.current = controller;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
        cache: 'no-store',
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authenticated || !data?.user) {
        throw new Error(data?.message || 'Invalid username or password.');
      }

      if (controller.signal.aborted) return;
      setFeedback({ kind: 'success', message: data.message || 'Signed in successfully.' });
      setPassword('');
      onSuccess?.(data.user as AuthUser);
    } catch (err) {
      if (controller.signal.aborted) return;
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to connect to the server.',
      });
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setBusy(false);
      }
    }
  };

  if (!inline && (!mounted || !isOpen)) return null;

  const content = (
    <div
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      aria-describedby={feedback ? feedbackId : undefined}
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : true}
      className={`relative mx-auto w-full max-w-[440px] overflow-y-auto rounded-2xl border p-6 sm:p-8 transition-colors shadow-2xl outline-none ${
        inline
          ? 'border-white/10 bg-[#121215] text-zinc-100'
          : 'border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-[#121215] dark:text-zinc-100'
      }`}
      style={{ maxHeight: inline ? '100%' : 'calc(100dvh - 2rem)' }}
      onClick={(event) => event.stopPropagation()}
    >
      {onClose && !inline && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-4 top-4 rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
        >
          <X size={18} strokeWidth={1.8} />
        </button>
      )}

      <header className="pb-6">
        <div className="mb-2.5 flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
            <KeyRound size={14} strokeWidth={2} />
          </span>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            Authorized Access
          </span>
        </div>
        <h2
          id={headingId}
          className="text-2xl font-bold leading-tight tracking-tight text-zinc-950 dark:text-white sm:text-[26px]"
        >
          Sign In to Watch
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400 sm:text-[13px]">
          Streaming is only available for accounts created and authorized by the Administrator.
        </p>
      </header>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor={usernameId}
            className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300"
          >
            Username
          </label>
          <div className="relative">
            <User
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
            />
            <input
              id={usernameId}
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (feedback?.kind === 'error') setFeedback(null);
              }}
              disabled={busy}
              placeholder="username"
              autoComplete="username"
              spellCheck={false}
              className={`h-11 w-full rounded-lg border py-2 pl-10 pr-3.5 text-sm outline-none transition-colors focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20 disabled:opacity-50 ${
                inline
                  ? 'border-zinc-700/80 bg-black/40 text-white placeholder:text-zinc-500'
                  : 'border-zinc-300 bg-zinc-50/80 text-zinc-900 dark:border-zinc-700/80 dark:bg-black/40 dark:text-white dark:placeholder:text-zinc-500'
              }`}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={passwordId}
            className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300"
          >
            Password
          </label>
          <div className="relative">
            <Lock
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
            />
            <input
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (feedback?.kind === 'error') setFeedback(null);
              }}
              disabled={busy}
              placeholder="Enter password..."
              autoComplete="current-password"
              spellCheck={false}
              className={`h-11 w-full rounded-lg border py-2 pl-10 pr-11 text-sm outline-none transition-colors focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20 disabled:opacity-50 ${
                inline
                  ? 'border-zinc-700/80 bg-black/40 text-white placeholder:text-zinc-500'
                  : 'border-zinc-300 bg-zinc-50/80 text-zinc-900 dark:border-zinc-700/80 dark:bg-black/40 dark:text-white dark:placeholder:text-zinc-500'
              }`}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((v) => !v)}
              disabled={busy}
              className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200"
            >
              {showPassword ? <EyeOff size={16} strokeWidth={1.8} /> : <Eye size={16} strokeWidth={1.8} />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy || !username.trim() || !password}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white shadow-md shadow-rose-600/20 transition-all hover:bg-rose-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
          {busy ? 'Verifying...' : 'Sign In'}
        </button>
      </form>

      {feedback && (
        <div
          id={feedbackId}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`mt-4 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            feedback.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-300'
          }`}
        >
          {feedback.kind === 'error' ? (
            <AlertCircle size={15} className="shrink-0 text-red-500 dark:text-red-400" />
          ) : (
            <Check size={15} className="shrink-0 text-emerald-500 dark:text-emerald-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <p className="mt-5 border-t border-zinc-200 pt-4 text-[11px] leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        Don&apos;t have an account or your access has expired? Contact the administrator for access or renewal.
      </p>
    </div>
  );

  if (inline) {
    return (
      <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-black/90 p-3 sm:p-5">
        {content}
      </div>
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm dark:bg-black/80 dark:backdrop-blur-md sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      {content}
    </div>,
    document.body
  );
};

export default LoginModal;
