'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { AuthUser } from './ui/AuthUserTypes';
import { LoginModal } from './ui/LoginModal';
import { ChangePasswordModal } from './ui/ChangePasswordModal';
import { clearWatchHistory, syncWatchHistoryWithServer } from '@/lib/watchHistory';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  syncingHistory: boolean;
  syncWatchHistoryNow: () => Promise<void>;
  refreshAuth: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  loginModalOpen: boolean;
  openLoginModal: (message?: string | null) => void;
  closeLoginModal: () => void;
  changePasswordModalOpen: boolean;
  openChangePasswordModal: () => void;
  closeChangePasswordModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const AUTH_SYNC_KEY = 'sarui_auth_sync';

function TrafficTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin')) return;

    const controller = new AbortController();
    fetch('/api/analytics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
      cache: 'no-store',
      signal: controller.signal,
    }).catch(() => {});

    return () => controller.abort();
  }, [pathname]);

  return null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingHistory, setSyncingHistory] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginMessage, setLoginMessage] = useState<string | null>(null);
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);

  const syncWatchHistoryNow = useCallback(async () => {
    setSyncingHistory(true);
    try {
      await syncWatchHistoryWithServer();
    } finally {
      setSyncingHistory(false);
    }
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.authenticated && data?.user) {
        const authed = data.user as AuthUser;
        setUser(authed);
        void syncWatchHistoryNow();
        return authed;
      }
      setUser(null);
      return null;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [syncWatchHistoryNow]);

  useEffect(() => {
    void refreshAuth();
    const onStorage = (e: StorageEvent) => {
      if (e.key === AUTH_SYNC_KEY) {
        void refreshAuth();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refreshAuth]);

  const broadcastSync = () => {
    try {
      localStorage.setItem(AUTH_SYNC_KEY, String(Date.now()));
    } catch {}
  };

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', cache: 'no-store' });
    } catch {}
    clearWatchHistory();
    setUser(null);
    broadcastSync();
  }, []);

  const openLoginModal = useCallback((message?: string | null) => {
    setLoginMessage(message ?? null);
    setLoginModalOpen(true);
  }, []);

  const closeLoginModal = useCallback(() => {
    setLoginModalOpen(false);
    setLoginMessage(null);
  }, []);

  const openChangePasswordModal = useCallback(() => {
    setChangePasswordModalOpen(true);
  }, []);

  const closeChangePasswordModal = useCallback(() => {
    setChangePasswordModalOpen(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        syncingHistory,
        syncWatchHistoryNow,
        refreshAuth,
        logout,
        loginModalOpen,
        openLoginModal,
        closeLoginModal,
        changePasswordModalOpen,
        openChangePasswordModal,
        closeChangePasswordModal,
      }}
    >
      <TrafficTracker />
      {children}
      <LoginModal
        isOpen={loginModalOpen}
        onClose={closeLoginModal}
        initialMessage={loginMessage}
        onSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          setLoginModalOpen(false);
          setLoginMessage(null);
          void syncWatchHistoryNow();
          broadcastSync();
        }}
      />
      {user && (
        <ChangePasswordModal
          isOpen={changePasswordModalOpen}
          onClose={closeChangePasswordModal}
        />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
