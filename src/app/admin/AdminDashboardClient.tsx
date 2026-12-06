'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  Clock,
  Copy,
  Edit3,
  Eye,
  Film,
  KeyRound,
  LoaderCircle,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Tv,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import type { AuthUser } from '@/components/ui/AuthUserTypes';
import { formatRemainingExpiry } from '@/lib/license';

type TabId = 'overview' | 'users' | 'watches' | 'audit';

interface OverviewStats {
  trafficToday: number;
  pageViewsToday: number;
  uniqueIpsToday: number;
  watchesToday: number;
  anomaliesToday: number;
  totalUsers: number;
  activeUsers: number;
  expiredUsers: number;
  disabledUsers: number;
  activeSessionsNow: number;
}

interface HourlyPoint {
  bucketIso: string;
  visits: number;
  watches: number;
  anomalies: number;
  totalEvents: number;
}

interface TopWatchedItem {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  title: string;
  watchCount: number;
  uniqueViewers: number;
}

interface AuditLogItem {
  id: number;
  eventType: string;
  severity: 'info' | 'warn' | 'critical';
  isAnomaly: boolean;
  userId: number | null;
  username: string | null;
  ipAddress: string;
  userAgent: string | null;
  path: string | null;
  detail: string | null;
  createdAt: string | null;
}

interface WatchLogItem {
  id: number;
  userId: number;
  username: string;
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  title: string;
  season: string | null;
  episode: number | null;
  serverId: string;
  progressSeconds: number;
  durationSeconds: number | null;
  ipAddress: string;
  userAgent: string | null;
  startedAt: string | null;
  updatedAt: string | null;
}

interface ManagedUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  isActive: boolean;
  status: 'active' | 'expired' | 'disabled';
  expiresAt: string | null;
  maxDevices: number;
  note: string | null;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  createdAt: string | null;
  activeSessions: number;
  totalWatches: number;
  lastWatchTitle: string | null;
  lastWatchAt: string | null;
}

const DURATION_PRESETS = [
  { value: '1h', label: '1 Jam' },
  { value: '24h', label: '24 Jam' },
  { value: '7d', label: '7 Hari' },
  { value: '30d', label: '30 Hari' },
  { value: '90d', label: '90 Hari' },
  { value: '180d', label: '6 Bulan (180 Hari)' },
  { value: '365d', label: '1 Tahun' },
  { value: 'permanent', label: 'Permanen (Tanpa Batas)' },
  { value: 'custom', label: 'Tanggal Custom' },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSecondsCompact(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function summarizeUa(ua: string | null | undefined): string {
  if (!ua) return '-';
  if (/mobile|android|iphone|ipad/i.test(ua)) {
    if (/iphone|ipad/i.test(ua)) return 'iOS Mobile';
    return 'Android Mobile';
  }
  if (/edg\//i.test(ua)) return 'Edge Desktop';
  if (/chrome\//i.test(ua)) return 'Chrome Desktop';
  if (/firefox\//i.test(ua)) return 'Firefox Desktop';
  if (/safari\//i.test(ua)) return 'Safari Desktop';
  if (/curl|python|wget|postman|insomnia|axios/i.test(ua)) return 'CLI / Script';
  return ua.slice(0, 28);
}

function generateRandomPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  let out = '';
  const arr = new Uint32Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * chars.length);
  }
  for (let i = 0; i < length; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

export function AdminDashboardClient({
  initialUser,
  initialDbError,
}: {
  initialUser: AuthUser | null;
  initialDbError?: string | null;
}) {
  const { user: contextUser, loading: authLoading, refreshAuth } = useAuth();
  const effectiveUser = authLoading ? initialUser : contextUser ?? initialUser;

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [banner, setBanner] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    initialDbError ? { kind: 'error', text: initialDbError } : null
  );

  // Admin Login form state (when unauthenticated)
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Overview state
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [hourlyTraffic, setHourlyTraffic] = useState<HourlyPoint[]>([]);
  const [topWatched, setTopWatched] = useState<TopWatchedItem[]>([]);
  const [recentAnomalies, setRecentAnomalies] = useState<AuditLogItem[]>([]);
  const [recentWatches, setRecentWatches] = useState<WatchLogItem[]>([]);

  // Users state
  const [usersLoading, setUsersLoading] = useState(false);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);

  // Create user form
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'user' | 'admin'>('user');
  const [newPreset, setNewPreset] = useState('30d');
  const [newCustomDate, setNewCustomDate] = useState('');
  const [newMaxDevices, setNewMaxDevices] = useState(2);
  const [newNote, setNewNote] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit user form
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPreset, setEditPreset] = useState('keep');
  const [editCustomDate, setEditCustomDate] = useState('');
  const [editMaxDevices, setEditMaxDevices] = useState(2);
  const [editNote, setEditNote] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  // Watch logs state
  const [watchLoading, setWatchLoading] = useState(false);
  const [watchLogs, setWatchLogs] = useState<WatchLogItem[]>([]);
  const [watchSearch, setWatchSearch] = useState('');
  const [watchMediaType, setWatchMediaType] = useState('all');
  const [watchDays, setWatchDays] = useState('7');
  const [watchPage, setWatchPage] = useState(1);
  const [watchTotalPages, setWatchTotalPages] = useState(1);

  // Audit logs state
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditAnomaliesOnly, setAuditAnomaliesOnly] = useState(false);
  const [auditSeverity, setAuditSeverity] = useState('all');
  const [auditEventType, setAuditEventType] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditDays, setAuditDays] = useState('7');
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal memuat overview.');
      setStats(data.stats || null);
      setHourlyTraffic(data.hourlyTraffic || []);
      setTopWatched(data.topWatched || []);
      setRecentAnomalies(data.recentAnomalies || []);
      setRecentWatches(data.recentWatches || []);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat overview.',
      });
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const q = new URLSearchParams();
      if (userSearch.trim()) q.set('search', userSearch.trim());
      if (userStatusFilter !== 'all') q.set('status', userStatusFilter);
      const res = await fetch(`/api/admin/users?${q.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal memuat daftar user.');
      setUsers(data.users || []);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat daftar user.',
      });
    } finally {
      setUsersLoading(false);
    }
  }, [userSearch, userStatusFilter]);

  const loadWatchLogs = useCallback(async () => {
    setWatchLoading(true);
    try {
      const q = new URLSearchParams({
        page: String(watchPage),
        limit: '25',
        mediaType: watchMediaType,
        days: watchDays,
      });
      if (watchSearch.trim()) q.set('search', watchSearch.trim());
      const res = await fetch(`/api/admin/watch-logs?${q.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal memuat log tontonan.');
      setWatchLogs(data.logs || []);
      setWatchTotalPages(data.pagination?.totalPages || 1);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat log tontonan.',
      });
    } finally {
      setWatchLoading(false);
    }
  }, [watchPage, watchMediaType, watchDays, watchSearch]);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const q = new URLSearchParams({
        page: String(auditPage),
        limit: '25',
        severity: auditSeverity,
        eventType: auditEventType,
        days: auditDays,
      });
      if (auditAnomaliesOnly) q.set('anomaliesOnly', '1');
      if (auditSearch.trim()) q.set('search', auditSearch.trim());
      const res = await fetch(`/api/admin/audit-logs?${q.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal memuat audit log.');
      setAuditLogs(data.logs || []);
      setAuditTotalPages(data.pagination?.totalPages || 1);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat audit log.',
      });
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage, auditAnomaliesOnly, auditSeverity, auditEventType, auditSearch, auditDays]);

  useEffect(() => {
    if (!effectiveUser || effectiveUser.role !== 'admin') return;
    if (activeTab === 'overview') void loadOverview();
    if (activeTab === 'users') void loadUsers();
    if (activeTab === 'watches') void loadWatchLogs();
    if (activeTab === 'audit') void loadAuditLogs();
  }, [effectiveUser, activeTab, loadOverview, loadUsers, loadWatchLogs, loadAuditLogs]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginBusy) return;
    setLoginBusy(true);
    setLoginError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword }),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authenticated) {
        throw new Error(data?.message || 'Login gagal.');
      }
      setLoginPassword('');
      await refreshAuth();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createBusy) return;
    setCreateBusy(true);
    setBanner(null);

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName,
          password: newPassword,
          role: newRole,
          durationPreset: newPreset,
          expiresAt: newPreset === 'custom' ? newCustomDate : null,
          maxDevices: newMaxDevices,
          note: newNote,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal membuat user.');
      setBanner({ kind: 'success', text: data.message || 'User berhasil dibuat.' });
      setShowCreateModal(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('user');
      setNewPreset('30d');
      setNewCustomDate('');
      setNewMaxDevices(2);
      setNewNote('');
      await loadUsers();
      void loadOverview();
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal membuat user.' });
    } finally {
      setCreateBusy(false);
    }
  };

  const openEditUser = (u: ManagedUser) => {
    setEditingUser(u);
    setEditDisplayName(u.displayName);
    setEditPassword('');
    setEditPreset('keep');
    setEditCustomDate('');
    setEditMaxDevices(u.maxDevices);
    setEditNote(u.note || '');
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || editBusy) return;
    setEditBusy(true);
    setBanner(null);

    try {
      const payload: Record<string, unknown> = {
        displayName: editDisplayName,
        maxDevices: editMaxDevices,
        note: editNote,
      };
      if (editPassword.trim()) payload.password = editPassword.trim();
      if (editPreset !== 'keep') {
        payload.durationPreset = editPreset;
        if (editPreset === 'custom') payload.expiresAt = editCustomDate;
      }

      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal memperbarui user.');
      setBanner({ kind: 'success', text: data.message || 'User diperbarui.' });
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui user.' });
    } finally {
      setEditBusy(false);
    }
  };

  const handleQuickPatch = async (u: ManagedUser, payload: Record<string, unknown>) => {
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Aksi gagal.');
      setBanner({ kind: 'success', text: data.message || 'Berhasil.' });
      await loadUsers();
      void loadOverview();
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Aksi gagal.' });
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    if (!window.confirm(`Hapus permanen user "${u.username}"? Semua riwayat tontonan user ini juga akan terhapus.`)) {
      return;
    }
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Gagal menghapus user.');
      setBanner({ kind: 'success', text: data.message || 'User dihapus.' });
      await loadUsers();
      void loadOverview();
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus user.' });
    }
  };

  if (!effectiveUser) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-140px)] max-w-md items-center px-5 pb-16 pt-[108px]">
        <div className="w-full rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-white/10 dark:bg-[#121215] sm:p-8">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500">
              <ShieldCheck size={16} />
            </span>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-500">
              Admin Portal
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Login Admin
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Masuk menggunakan akun admin yang diinisiasi di environment (.env) untuk mengelola user dan audit sistem.
          </p>

          {banner?.kind === 'error' && (
            <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-500 dark:text-red-300">
              {banner.text}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="mt-5 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Username Admin
              </label>
              <div className="relative">
                <User size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-10 pr-3 text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Password
              </label>
              <div className="relative">
                <Lock size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-10 pr-3 text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                />
              </div>
            </div>
            {loginError && (
              <p className="text-xs font-medium text-red-500 dark:text-red-400">{loginError}</p>
            )}
            <button
              type="submit"
              disabled={loginBusy || !loginUsername.trim() || !loginPassword}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-rose-600 text-sm font-semibold text-white transition-colors hover:bg-rose-500 disabled:opacity-50"
            >
              {loginBusy && <LoaderCircle size={16} className="animate-spin" />}
              Masuk ke Dashboard
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (effectiveUser.role !== 'admin') {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-140px)] max-w-lg items-center px-5 pb-16 pt-[108px]">
        <div className="w-full rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-xl dark:border-white/10 dark:bg-[#121215]">
          <ShieldOff size={36} className="mx-auto mb-4 text-rose-500" />
          <h1 className="text-xl font-bold text-zinc-950 dark:text-white">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            Halaman ini hanya dapat diakses oleh Administrator. Anda masuk sebagai{' '}
            <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
              @{effectiveUser.username}
            </span>.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-rose-600 px-5 text-sm font-semibold text-white hover:bg-rose-500"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  const maxHourlyBar = Math.max(
    1,
    ...hourlyTraffic.map((p) => Math.max(p.visits + p.watches, p.anomalies))
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-20 pt-[96px] sm:px-8 lg:px-10">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <ShieldCheck size={16} className="text-rose-500" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-500">
              SaruiMov Control & Audit
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl">
            Admin Dashboard
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
            Pantau trafik harian, aktivitas tontonan user, kelola masa aktif akun, dan deteksi anomali akses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setNewPassword(generateRandomPassword());
              setShowCreateModal(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-rose-500 sm:text-sm"
          >
            <UserPlus size={16} />
            Tambah User
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'overview') void loadOverview();
              if (activeTab === 'users') void loadUsers();
              if (activeTab === 'watches') void loadWatchLogs();
              if (activeTab === 'audit') void loadAuditLogs();
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="status"
          className={`mt-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium sm:text-sm ${
            banner.kind === 'error'
              ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Tutup notifikasi">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-zinc-200 pb-3 dark:border-white/10">
        {(
          [
            { id: 'overview', label: 'Overview & Trafik', icon: BarChart3 },
            { id: 'users', label: 'Kelola User', icon: Users },
            { id: 'watches', label: 'Log Tontonan', icon: Film },
            { id: 'audit', label: 'Audit & Anomali', icon: ShieldAlert },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm ${
                active
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
              }`}
            >
              <Icon size={16} />
              {tab.label}
              {tab.id === 'audit' && stats && stats.anomaliesToday > 0 && (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {stats.anomaliesToday}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="mt-6 space-y-6">
          {overviewLoading && !stats ? (
            <div className="flex items-center justify-center py-20 text-zinc-500">
              <LoaderCircle className="mr-2 h-5 w-5 animate-spin" />
              Memuat statistik...
            </div>
          ) : (
            <>
              {/* KPI Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    <span>Trafik Hari Ini</span>
                    <Activity size={16} className="text-sky-500" />
                  </div>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
                    {stats?.trafficToday ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {stats?.pageViewsToday ?? 0} page views · {stats?.uniqueIpsToday ?? 0} IP unik
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    <span>Tontonan Hari Ini</span>
                    <Film size={16} className="text-emerald-500" />
                  </div>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
                    {stats?.watchesToday ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {stats?.activeSessionsNow ?? 0} sesi aktif (30 menit terakhir)
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    <span>User Aktif</span>
                    <UserCheck size={16} className="text-violet-500" />
                  </div>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
                    {stats?.activeUsers ?? 0}
                    <span className="text-base font-normal text-zinc-400"> / {stats?.totalUsers ?? 0}</span>
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {stats?.expiredUsers ?? 0} expired · {stats?.disabledUsers ?? 0} nonaktif
                  </p>
                </div>

                <div
                  className={`rounded-xl border p-5 ${
                    (stats?.anomaliesToday ?? 0) > 0
                      ? 'border-rose-500/40 bg-rose-500/5 dark:bg-rose-950/20'
                      : 'border-zinc-200 bg-white dark:border-white/10 dark:bg-[#121215]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    <span>Anomali Hari Ini</span>
                    <AlertTriangle
                      size={16}
                      className={(stats?.anomaliesToday ?? 0) > 0 ? 'text-rose-500' : 'text-zinc-400'}
                    />
                  </div>
                  <p
                    className={`mt-2 text-3xl font-bold tracking-tight ${
                      (stats?.anomaliesToday ?? 0) > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-zinc-950 dark:text-white'
                    }`}
                  >
                    {stats?.anomaliesToday ?? 0}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAuditAnomaliesOnly(true);
                      setActiveTab('audit');
                    }}
                    className="mt-1 text-xs font-medium text-rose-500 hover:underline"
                  >
                    Lihat log anomali →
                  </button>
                </div>
              </div>

              {/* 24h Traffic Bar Chart + Top Watched */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215] lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                        Aktivitas 24 Jam Terakhir
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Distribusi kunjungan, pemutaran video, dan anomali per jam
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Kunjungan
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Tontonan
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Anomali
                      </span>
                    </div>
                  </div>

                  <div className="mt-6 flex h-44 items-end gap-1.5 overflow-x-auto pb-1">
                    {hourlyTraffic.map((point) => {
                      const d = new Date(point.bucketIso);
                      const label = `${String(d.getHours()).padStart(2, '0')}`;
                      const visitH = Math.round((point.visits / maxHourlyBar) * 100);
                      const watchH = Math.round((point.watches / maxHourlyBar) * 100);
                      const anomH = Math.round((point.anomalies / maxHourlyBar) * 100);
                      return (
                        <div
                          key={point.bucketIso}
                          title={`${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} — ${point.visits} kunjungan, ${point.watches} tontonan, ${point.anomalies} anomali`}
                          className="group flex min-w-[14px] flex-1 flex-col items-center gap-1.5"
                        >
                          <div className="flex h-36 w-full items-end justify-center gap-[2px]">
                            <div
                              className="w-1.5 rounded-t bg-sky-500/85 transition-all group-hover:bg-sky-400"
                              style={{ height: `${Math.max(point.visits > 0 ? 6 : 2, visitH)}%` }}
                            />
                            <div
                              className="w-1.5 rounded-t bg-emerald-500/85 transition-all group-hover:bg-emerald-400"
                              style={{ height: `${Math.max(point.watches > 0 ? 6 : 0, watchH)}%` }}
                            />
                            {point.anomalies > 0 && (
                              <div
                                className="w-1.5 rounded-t bg-rose-500 transition-all"
                                style={{ height: `${Math.max(8, anomH)}%` }}
                              />
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-zinc-400">{label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Top Watched 7 Days */}
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                    Paling Banyak Ditonton (7 Hari)
                  </h2>
                  <div className="mt-4 space-y-3">
                    {topWatched.length === 0 ? (
                      <p className="py-8 text-center text-xs text-zinc-500">Belum ada data tontonan.</p>
                    ) : (
                      topWatched.map((item, idx) => (
                        <div
                          key={`${item.mediaType}-${item.tmdbId}`}
                          className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-2.5 last:border-0 last:pb-0 dark:border-white/[0.06]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                              <span className="mr-1.5 font-mono text-zinc-400">{idx + 1}.</span>
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-zinc-500">
                              {item.mediaType.toUpperCase()} · {item.uniqueViewers} viewer
                            </p>
                          </div>
                          <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-700 dark:bg-white/10 dark:text-zinc-200">
                            {item.watchCount}×
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Recent Anomalies + Recent Watches */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Deteksi Anomali Terbaru
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setAuditAnomaliesOnly(true);
                        setActiveTab('audit');
                      }}
                      className="text-xs font-medium text-rose-500 hover:underline"
                    >
                      Semua anomali
                    </button>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {recentAnomalies.length === 0 ? (
                      <p className="py-8 text-center text-xs text-zinc-500">
                        Tidak ada anomali tercatat. Semua akses aman.
                      </p>
                    ) : (
                      recentAnomalies.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.02]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                  item.severity === 'critical'
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {item.severity}
                              </span>
                              <span className="font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                {item.eventType}
                              </span>
                            </div>
                            <span className="text-[11px] text-zinc-400">
                              {formatDateTime(item.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                            {item.detail || '-'}
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-zinc-400">
                            IP: {item.ipAddress} · User: {item.username || 'guest'} · {summarizeUa(item.userAgent)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#121215]">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Aktivitas Tontonan Terbaru
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('watches')}
                      className="text-xs font-medium text-rose-500 hover:underline"
                    >
                      Semua log
                    </button>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {recentWatches.length === 0 ? (
                      <p className="py-8 text-center text-xs text-zinc-500">Belum ada riwayat tontonan.</p>
                    ) : (
                      recentWatches.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.02]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-white">
                              {w.title}
                              {w.mediaType === 'tv' && w.season && w.episode != null
                                ? ` (S${w.season}E${w.episode})`
                                : ''}
                            </p>
                            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                                @{w.username}
                              </span>{' '}
                              · {w.serverId} · IP {w.ipAddress}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                              {formatSecondsCompact(w.progressSeconds)}
                              {w.durationSeconds ? ` / ${formatSecondsCompact(w.durationSeconds)}` : ''}
                            </p>
                            <p className="mt-0.5 text-[10px] text-zinc-400">
                              {formatDateTime(w.startedAt)}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: KELOLA USER */}
      {activeTab === 'users' && (
        <div className="mt-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Cari username, nama, catatan, atau IP..."
                className="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-rose-500 dark:border-white/10 dark:bg-[#121215] dark:text-white sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'active', 'expired', 'disabled'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setUserStatusFilter(st)}
                  className={`h-9 rounded-lg border px-3 text-xs font-medium capitalize transition-colors ${
                    userStatusFilter === st
                      ? 'border-rose-500 bg-rose-600 text-white'
                      : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:bg-[#121215] dark:text-zinc-300'
                  }`}
                >
                  {st === 'all' ? 'Semua' : st === 'active' ? 'Aktif' : st === 'expired' ? 'Expired' : 'Nonaktif'}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#121215]">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Status & Expired</th>
                  <th className="px-4 py-3">Device / Sesi</th>
                  <th className="px-4 py-3">Aktivitas Terakhir</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
                {usersLoading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500">
                      <LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />
                      Memuat daftar user...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500">
                      Tidak ada user yang cocok.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-zinc-900 dark:text-white">
                            {u.displayName}
                          </span>
                          {u.role === 'admin' && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-600 dark:text-amber-300">
                              ADMIN
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-zinc-500">@{u.username}</p>
                        {u.note && (
                          <p className="mt-1 text-[11px] text-zinc-400">{u.note}</p>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            u.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : u.status === 'expired'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'bg-red-500/15 text-red-600 dark:text-red-300'
                          }`}
                        >
                          {u.status === 'active' ? 'Aktif' : u.status === 'expired' ? 'Expired' : 'Nonaktif'}
                        </span>
                        <p className="mt-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                          {u.expiresAt ? formatRemainingExpiry(u.expiresAt) : 'Permanen'}
                        </p>
                        {u.expiresAt && (
                          <p className="text-[10px] text-zinc-400">{formatDateTime(u.expiresAt)}</p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                        <p>{u.activeSessions} / {u.maxDevices} sesi aktif</p>
                        <p className="mt-0.5 text-zinc-400">{u.totalWatches} total tontonan</p>
                      </td>

                      <td className="px-4 py-3.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <p>Login: {u.lastLoginIp || '-'} ({formatDateTime(u.lastLoginAt)})</p>
                        <p className="mt-0.5 truncate max-w-[230px]">
                          Nonton: {u.lastWatchTitle || '-'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            title="Edit / Perpanjang / Reset Password"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/10"
                          >
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQuickPatch(u, { extendDays: 30 })}
                            title="Tambah masa aktif +30 hari"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-emerald-600 hover:bg-emerald-50 dark:border-white/10 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                          >
                            <Clock size={13} /> +30d
                          </button>
                          {u.id !== effectiveUser.id && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleQuickPatch(u, { isActive: !u.isActive })}
                                className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/10"
                              >
                                {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickPatch(u, { revokeSessions: true })}
                                title="Cabut semua sesi aktif (paksa logout)"
                                className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-amber-600 hover:bg-amber-50 dark:border-white/10 dark:text-amber-400 dark:hover:bg-amber-500/10"
                              >
                                Kick
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u)}
                                title="Hapus user"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-500/20 text-red-500 hover:bg-red-500/10"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: LOG TONTONAN */}
      {activeTab === 'watches' && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={watchSearch}
                onChange={(e) => {
                  setWatchSearch(e.target.value);
                  setWatchPage(1);
                }}
                placeholder="Cari username, judul film/series, IP, atau TMDB ID..."
                className="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-rose-500 dark:border-white/10 dark:bg-[#121215] dark:text-white"
              />
            </div>

            <select
              value={watchMediaType}
              onChange={(e) => {
                setWatchMediaType(e.target.value);
                setWatchPage(1);
              }}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#121215] dark:text-white"
            >
              <option value="all">Semua Tipe</option>
              <option value="movie">Movie</option>
              <option value="tv">TV Series</option>
            </select>

            <select
              value={watchDays}
              onChange={(e) => {
                setWatchDays(e.target.value);
                setWatchPage(1);
              }}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#121215] dark:text-white"
            >
              <option value="1">24 Jam Terakhir</option>
              <option value="7">7 Hari Terakhir</option>
              <option value="30">30 Hari Terakhir</option>
              <option value="all">Semua Waktu</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#121215]">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Konten</th>
                  <th className="px-4 py-3">Server</th>
                  <th className="px-4 py-3">Durasi Tonton</th>
                  <th className="px-4 py-3">IP & Perangkat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
                {watchLoading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-zinc-500">
                      <LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />
                      Memuat log tontonan...
                    </td>
                  </tr>
                ) : watchLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-zinc-500">
                      Belum ada catatan tontonan untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  watchLogs.map((w) => (
                    <tr key={w.id} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-3 text-[11px] text-zinc-500">{formatDateTime(w.startedAt)}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                        @{w.username}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-white">
                          {w.mediaType === 'tv' ? <Tv size={13} className="text-sky-500" /> : <Film size={13} className="text-rose-500" />}
                          <span>
                            {w.title}
                            {w.mediaType === 'tv' && w.season && w.episode != null
                              ? ` · S${w.season}E${w.episode}`
                              : ''}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-zinc-400">TMDB #{w.tmdbId}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                        {w.serverId}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-700 dark:text-zinc-200">
                        {formatSecondsCompact(w.progressSeconds)}
                        {w.durationSeconds ? ` / ${formatSecondsCompact(w.durationSeconds)}` : ''}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-zinc-500">
                        <p className="font-mono text-zinc-700 dark:text-zinc-300">{w.ipAddress}</p>
                        <p>{summarizeUa(w.userAgent)}</p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Halaman {watchPage} dari {watchTotalPages}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={watchPage <= 1}
                onClick={() => setWatchPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-white/10"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={watchPage >= watchTotalPages}
                onClick={() => setWatchPage((p) => p + 1)}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-white/10"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT & ANOMALI */}
      {activeTab === 'audit' && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
                placeholder="Cari IP, username, path, atau detail..."
                className="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-rose-500 dark:border-white/10 dark:bg-[#121215] dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setAuditAnomaliesOnly((v) => !v);
                setAuditPage(1);
              }}
              className={`inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
                auditAnomaliesOnly
                  ? 'border-rose-500 bg-rose-600 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 dark:border-white/10 dark:bg-[#121215] dark:text-zinc-200'
              }`}
            >
              <AlertTriangle size={14} />
              Hanya Anomali
            </button>

            <select
              value={auditSeverity}
              onChange={(e) => {
                setAuditSeverity(e.target.value);
                setAuditPage(1);
              }}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#121215] dark:text-white"
            >
              <option value="all">Semua Severity</option>
              <option value="critical">Critical</option>
              <option value="warn">Warn</option>
              <option value="info">Info</option>
            </select>

            <select
              value={auditEventType}
              onChange={(e) => {
                setAuditEventType(e.target.value);
                setAuditPage(1);
              }}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#121215] dark:text-white"
            >
              <option value="all">Semua Event</option>
              <option value="anomaly_account_sharing">anomaly_account_sharing</option>
              <option value="anomaly_brute_force">anomaly_brute_force</option>
              <option value="anomaly_multi_ip">anomaly_multi_ip</option>
              <option value="anomaly_unauthorized_api">anomaly_unauthorized_api</option>
              <option value="watch_unauthorized">watch_unauthorized</option>
              <option value="login_failed">login_failed</option>
              <option value="login_disabled">login_disabled</option>
              <option value="login_expired">login_expired</option>
              <option value="login_success">login_success</option>
              <option value="watch_authorized">watch_authorized</option>
              <option value="page_visit">page_visit</option>
            </select>

            <select
              value={auditDays}
              onChange={(e) => {
                setAuditDays(e.target.value);
                setAuditPage(1);
              }}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#121215] dark:text-white"
            >
              <option value="1">24 Jam</option>
              <option value="7">7 Hari</option>
              <option value="30">30 Hari</option>
              <option value="all">Semua</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#121215]">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Status & Event</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">IP & UA</th>
                  <th className="px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
                {auditLoading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500">
                      <LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />
                      Memuat log audit...
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500">
                      Tidak ada log audit ditemukan.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr
                      key={log.id}
                      className={
                        log.isAnomaly
                          ? 'bg-rose-500/[0.03] hover:bg-rose-500/[0.06]'
                          : 'hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]'
                      }
                    >
                      <td className="px-4 py-3 text-[11px] text-zinc-500">{formatDateTime(log.createdAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              log.severity === 'critical'
                                ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                                : log.severity === 'warn'
                                ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                                : 'bg-zinc-200 text-zinc-700 dark:bg-white/10 dark:text-zinc-300'
                            }`}
                          >
                            {log.severity}
                          </span>
                          {log.isAnomaly && (
                            <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                              ANOMALI
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                          {log.eventType}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                        {log.username ? `@${log.username}` : <span className="text-zinc-400">guest</span>}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-zinc-500">
                        <p className="font-mono text-zinc-700 dark:text-zinc-300">{log.ipAddress}</p>
                        <p>{summarizeUa(log.userAgent)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-700 dark:text-zinc-300">
                        <p>{log.detail || '-'}</p>
                        {log.path && (
                          <p className="mt-0.5 font-mono text-[10px] text-zinc-400">{log.path}</p>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Halaman {auditPage} dari {auditTotalPages}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={auditPage <= 1}
                onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-white/10"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={auditPage >= auditTotalPages}
                onClick={() => setAuditPage((p) => p + 1)}
                className="rounded-md border border-zinc-200 px-3 py-1.5 disabled:opacity-40 dark:border-white/10"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE USER */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#121215]">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-4 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Plus size={18} className="text-rose-500" />
                <h2 className="text-lg font-bold text-zinc-950 dark:text-white">Buat Akun User Baru</h2>
              </div>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="mt-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Username *</label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="misal: budi2026"
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Nama Tampilan</label>
                  <input
                    type="text"
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Budi Santoso"
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="font-medium text-zinc-600 dark:text-zinc-300">Password *</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateRandomPassword())}
                      className="text-[11px] font-medium text-rose-500 hover:underline"
                    >
                      Generate Acak
                    </button>
                    {newUsername && newPassword && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(`Username: ${newUsername}\nPassword: ${newPassword}`);
                          setCopiedCreds(true);
                          setTimeout(() => setCopiedCreds(false), 2000);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                      >
                        {copiedCreds ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                        {copiedCreds ? 'Tersalin' : 'Salin Akun'}
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 font-mono text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Masa Aktif</label>
                  <select
                    value={newPreset}
                    onChange={(e) => setNewPreset(e.target.value)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 text-xs dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  >
                    {DURATION_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Maks Device/IP</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newMaxDevices}
                    onChange={(e) => setNewMaxDevices(Number(e.target.value) || 2)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Role</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value === 'admin' ? 'admin' : 'user')}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 text-xs dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  >
                    <option value="user">User Biasa</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>

              {newPreset === 'custom' && (
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Tanggal Expired Custom</label>
                  <input
                    type="datetime-local"
                    required
                    value={newCustomDate}
                    onChange={(e) => setNewCustomDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Catatan (Opsional)</label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="misal: Teman kantor / Paket 6 bulan"
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="h-10 rounded-lg border border-zinc-200 px-4 font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-600 px-5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {createBusy && <LoaderCircle size={14} className="animate-spin" />}
                  Simpan User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT USER */}
      {editingUser && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingUser(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#121215]">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-4 dark:border-white/10">
              <div className="flex items-center gap-2">
                <KeyRound size={18} className="text-rose-500" />
                <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
                  Edit User @{editingUser.username}
                </h2>
              </div>
              <button type="button" onClick={() => setEditingUser(null)} className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleUpdateUser} className="mt-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Nama Tampilan</label>
                  <input
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Maks Device/IP</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={editMaxDevices}
                    onChange={(e) => setEditMaxDevices(Number(e.target.value) || 2)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">
                  Reset Password (kosongkan jika tidak ingin mengubah)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Password baru minimal 6 karakter..."
                    className="h-10 flex-1 rounded-lg border border-zinc-300 bg-zinc-50 px-3 font-mono text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setEditPassword(generateRandomPassword())}
                    className="rounded-lg border border-zinc-200 px-3 font-medium text-rose-500 hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/5"
                  >
                    Acak
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">
                  Ubah Masa Aktif (Saat ini: {editingUser.expiresAt ? formatDateTime(editingUser.expiresAt) : 'Permanen'})
                </label>
                <select
                  value={editPreset}
                  onChange={(e) => setEditPreset(e.target.value)}
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-xs dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                >
                  <option value="keep">Pertahankan tanggal saat ini</option>
                  {DURATION_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>Set baru: {p.label}</option>
                  ))}
                </select>
              </div>

              {editPreset === 'custom' && (
                <div>
                  <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Tanggal Expired Custom</label>
                  <input
                    type="datetime-local"
                    required
                    value={editCustomDate}
                    onChange={(e) => setEditCustomDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium text-zinc-600 dark:text-zinc-300">Catatan</label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-zinc-700 dark:bg-black/40 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="h-10 rounded-lg border border-zinc-200 px-4 font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-600 px-5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {editBusy && <LoaderCircle size={14} className="animate-spin" />}
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
