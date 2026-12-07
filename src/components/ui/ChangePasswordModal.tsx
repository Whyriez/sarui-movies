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
  X,
} from 'lucide-react';

interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Feedback = { kind: 'error' | 'success'; message: string } | null;

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  isOpen,
  onClose,
}) => {
  const headingId = useId();
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();
  const feedbackId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mounted, setMounted] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!isOpen) {
      requestRef.current?.abort();
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setRevokeOtherSessions(true);
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setFeedback(null);
      setBusy(false);
    }
    return () => {
      requestRef.current?.abort();
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!mounted || !isOpen) return;

    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = 'hidden';

    const focusFrame = requestAnimationFrame(() => panelRef.current?.focus());

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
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
  }, [isOpen, mounted, onClose]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    if (!currentPassword || !newPassword || !confirmPassword) {
      setFeedback({ kind: 'error', message: 'Please fill in all password fields.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      setFeedback({
        kind: 'error',
        message: 'New password must be between 6 and 128 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ kind: 'error', message: 'New password and confirmation do not match.' });
      return;
    }
    if (newPassword === currentPassword) {
      setFeedback({
        kind: 'error',
        message: 'New password must be different from your current password.',
      });
      return;
    }

    setBusy(true);
    setFeedback(null);

    const controller = new AbortController();
    requestRef.current = controller;

    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
          revokeOtherSessions,
        }),
        cache: 'no-store',
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Failed to update password.');
      }

      if (controller.signal.aborted) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({
        kind: 'success',
        message: data.message || 'Password updated successfully.',
      });
      closeTimerRef.current = setTimeout(() => {
        onClose();
      }, 1200);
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

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm dark:bg-black/80 dark:backdrop-blur-md sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={true}
        aria-labelledby={headingId}
        aria-describedby={feedback ? feedbackId : undefined}
        className="relative mx-auto w-full max-w-[440px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-2xl outline-none dark:border-zinc-800 dark:bg-[#121215] dark:text-zinc-100 sm:p-8"
        style={{ maxHeight: 'calc(100dvh - 2rem)' }}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-4 top-4 rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <X size={18} strokeWidth={1.8} />
        </button>

        <header className="pb-5">
          <div className="mb-2.5 flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
              <KeyRound size={14} strokeWidth={2} />
            </span>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Account Security
            </span>
          </div>
          <h2
            id={headingId}
            className="text-2xl font-bold leading-tight tracking-tight text-zinc-950 dark:text-white sm:text-[26px]"
          >
            Change Password
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400 sm:text-[13px]">
            Update your account password. Your current session will remain signed in.
          </p>
        </header>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor={currentId}
              className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300"
            >
              Current Password
            </label>
            <div className="relative">
              <Lock
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
              />
              <input
                id={currentId}
                type={showCurrent ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (feedback?.kind === 'error') setFeedback(null);
                }}
                disabled={busy}
                placeholder="Enter current password..."
                autoComplete="current-password"
                spellCheck={false}
                className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50/80 py-2 pl-10 pr-11 text-sm text-zinc-900 outline-none transition-colors focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-black/40 dark:text-white dark:placeholder:text-zinc-500"
              />
              <button
                type="button"
                aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                onClick={() => setShowCurrent((v) => !v)}
                disabled={busy}
                className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              >
                {showCurrent ? <EyeOff size={16} strokeWidth={1.8} /> : <Eye size={16} strokeWidth={1.8} />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor={newId}
              className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300"
            >
              New Password
            </label>
            <div className="relative">
              <Lock
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
              />
              <input
                id={newId}
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (feedback?.kind === 'error') setFeedback(null);
                }}
                disabled={busy}
                placeholder="Minimum 6 characters..."
                autoComplete="new-password"
                spellCheck={false}
                className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50/80 py-2 pl-10 pr-11 text-sm text-zinc-900 outline-none transition-colors focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-black/40 dark:text-white dark:placeholder:text-zinc-500"
              />
              <button
                type="button"
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
                onClick={() => setShowNew((v) => !v)}
                disabled={busy}
                className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              >
                {showNew ? <EyeOff size={16} strokeWidth={1.8} /> : <Eye size={16} strokeWidth={1.8} />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor={confirmId}
              className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300"
            >
              Confirm New Password
            </label>
            <div className="relative">
              <Lock
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
              />
              <input
                id={confirmId}
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (feedback?.kind === 'error') setFeedback(null);
                }}
                disabled={busy}
                placeholder="Re-enter new password..."
                autoComplete="new-password"
                spellCheck={false}
                className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50/80 py-2 pl-10 pr-11 text-sm text-zinc-900 outline-none transition-colors focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-black/40 dark:text-white dark:placeholder:text-zinc-500"
              />
              <button
                type="button"
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirm((v) => !v)}
                disabled={busy}
                className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              >
                {showConfirm ? <EyeOff size={16} strokeWidth={1.8} /> : <Eye size={16} strokeWidth={1.8} />}
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-zinc-600 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={revokeOtherSessions}
              onChange={(e) => setRevokeOtherSessions(e.target.checked)}
              disabled={busy}
              className="h-4 w-4 rounded border-zinc-300 text-rose-600 focus:ring-rose-500 dark:border-zinc-700 dark:bg-black/40"
            />
            <span>Sign out other active devices</span>
          </label>

          <button
            type="submit"
            disabled={busy || !currentPassword || !newPassword || !confirmPassword}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white shadow-md shadow-rose-600/20 transition-all hover:bg-rose-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
            {busy ? 'Updating Password...' : 'Update Password'}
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
      </div>
    </div>,
    document.body
  );
};

export default ChangePasswordModal;
