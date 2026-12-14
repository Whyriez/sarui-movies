'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  ChevronDown,
  LoaderCircle,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { STREAM_SERVERS } from '@/lib/streamServers';
import { formatDuration, getRemainingSecondsFromIso } from '@/lib/license';
import {
  saveWatchProgress,
  getWatchItem,
  formatProgressTime,
  pushWatchItemToServer,
} from '@/lib/watchHistory';
import { useAuth } from '../AuthProvider';
import { LoginModal } from './LoginModal';

export interface ModalProps {
  id?: string;
  isOpen?: boolean;
  onClose?: () => void;
  contentType: 'play' | 'trailer' | 'series' | null;
  title: string;
  tmdbId: string;
  trailerKey?: string | null;
  season?: string;
  episode?: number;
  posterPath?: string | null;
  backdropPath?: string | null;
}

const trimSlash = (value: string) => value.replace(/\/+$/, '');

const FALLBACK_SERVER_PRIORITY = ['server2', 'server5', 'server7', 'server4', 'server3', 'server6'];

const controlButton =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-white/55 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-30';

const Modal: React.FC<ModalProps> = ({
  id = 'modal',
  isOpen = true,
  onClose,
  contentType,
  title,
  tmdbId,
  trailerKey,
  season,
  episode,
  posterPath,
  backdropPath,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { user, loading: authLoading, refreshAuth, logout } = useAuth();

  const [selectedServer, setSelectedServer] = useState('server1');
  const selectedServerRef = useRef(selectedServer);
  selectedServerRef.current = selectedServer;
  const failedServersRef = useRef<Set<string>>(new Set());
  const [fallbackNotice, setFallbackNotice] = useState<{
    fromLabel: string;
    toLabel: string;
    visible: boolean;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasFrameError, setHasFrameError] = useState(false);
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [subtitleFileName, setSubtitleFileName] = useState('');
  const [showSubPanel, setShowSubPanel] = useState(false);
  const [isUploadingSub, setIsUploadingSub] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [restrictPopups, setRestrictPopups] = useState(true);

  const [authorizedUrl, setAuthorizedUrl] = useState<string | null>(null);
  const [authorizingStream, setAuthorizingStream] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const [resumeStartTime, setResumeStartTime] = useState<number | null>(null);
  const [resumeNotice, setResumeNotice] = useState<{ seconds: number; visible: boolean } | null>(null);
  const [activeSeason, setActiveSeason] = useState<string | undefined>(
    season ? String(season) : undefined
  );
  const [activeEpisode, setActiveEpisode] = useState<number | undefined>(
    episode != null ? Number(episode) : undefined
  );
  const activeSeasonRef = useRef<string | undefined>(season ? String(season) : undefined);
  const activeEpisodeRef = useRef<number | undefined>(
    episode != null ? Number(episode) : undefined
  );
  const latestProgressRef = useRef<number | null>(null);
  const latestDurationRef = useRef<number | null>(null);
  const watchLogIdRef = useRef<number | null>(null);
  const lastServerSyncAtRef = useRef<number>(0);

  const isTrailer = contentType === 'trailer';
  const isSeries = contentType === 'series';
  const activeServer = useMemo(
    () => STREAM_SERVERS.find((server) => server.id === selectedServer && !server.disabled) || STREAM_SERVERS[0],
    [selectedServer],
  );

  const trailerUrl = useMemo(() => {
    if (!isTrailer || !trailerKey) return null;
    const youtubeBase = trimSlash(process.env.NEXT_PUBLIC_YOUTUBE || 'https://www.youtube.com');
    return `${youtubeBase}/embed/${encodeURIComponent(trailerKey)}?autoplay=1&rel=0`;
  }, [isTrailer, trailerKey]);

  const embedUrl = isTrailer ? trailerUrl : authorizedUrl;

  const sandbox = !isTrailer && restrictPopups && activeServer.supportsSandbox
    ? 'allow-scripts allow-same-origin allow-forms allow-presentation allow-orientation-lock'
    : undefined;

  const flushServerProgress = useCallback(
    (progressSec: number, durationSec?: number | null) => {
      const watchLogId = watchLogIdRef.current;
      if (progressSec <= 0) return;

      if (watchLogId) {
        const payload = JSON.stringify({
          watchLogId,
          progressSeconds: Math.floor(progressSec),
          durationSeconds: durationSec && durationSec > 0 ? Math.floor(durationSec) : undefined,
        });

        fetch('/api/watch/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
          cache: 'no-store',
        }).catch(() => {});
      }

      if (user && tmdbId) {
        const curSeason = activeSeasonRef.current;
        const curEpisode = activeEpisodeRef.current;
        const updatedItem = saveWatchProgress({
          tmdbId: String(tmdbId),
          mediaType: isSeries ? 'tv' : 'movie',
          title,
          season: curSeason,
          episode: curEpisode,
          posterPath,
          backdropPath,
          progressSeconds: Math.floor(progressSec),
          durationSeconds: durationSec && durationSec > 0 ? Math.floor(durationSec) : undefined,
        });
        pushWatchItemToServer(updatedItem);
      }
    },
    [user, tmdbId, isSeries, title, posterPath, backdropPath],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  useEffect(() => {
    const nextSeason = season ? String(season) : undefined;
    const nextEpisode = episode != null ? Number(episode) : undefined;
    setActiveSeason(nextSeason);
    setActiveEpisode(nextEpisode);
    activeSeasonRef.current = nextSeason;
    activeEpisodeRef.current = nextEpisode;
  }, [tmdbId, season, episode, isOpen]);

  useEffect(() => {
    setSelectedServer('server1');
    selectedServerRef.current = 'server1';
    failedServersRef.current = new Set();
    setFallbackNotice(null);
    setSubtitleUrl(null);
    setSubtitleFileName('');
    setShowSubPanel(false);
    setUploadError('');
    setAuthorizedUrl(null);
    setAuthError(null);
    watchLogIdRef.current = null;
  }, [tmdbId, season, episode, contentType]);

  // Compute remaining expiry seconds for logged-in user
  useEffect(() => {
    if (!isOpen || !user?.expiresAt) {
      setRemainingSeconds(null);
      return;
    }
    const tick = () => {
      const rem = getRemainingSecondsFromIso(user.expiresAt);
      setRemainingSeconds(rem);
      if (rem !== null && rem <= 0) {
        setAuthorizedUrl(null);
        setAuthError('Your account has expired. Please contact an administrator to renew.');
        void refreshAuth();
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isOpen, user?.expiresAt, refreshAuth]);

  // Track watch history & auto-resume position
  useEffect(() => {
    if (!isOpen || isTrailer || !tmdbId || !user) {
      setResumeNotice(null);
      setResumeStartTime(null);
      return;
    }

    const previous = getWatchItem(tmdbId, isSeries ? 'tv' : 'movie');
    const isMatchingEpisode =
      !isSeries ||
      (previous?.season === (season ? String(season) : undefined) &&
        previous?.episode === (episode != null ? Number(episode) : undefined));

    let startPos: number | null = null;
    if (previous && isMatchingEpisode && previous.progressSeconds && previous.progressSeconds > 10) {
      const isCompleted =
        previous.durationSeconds && previous.progressSeconds >= previous.durationSeconds * 0.95;
      if (!isCompleted) {
        startPos = previous.progressSeconds;
        setResumeStartTime(startPos);
        setResumeNotice({ seconds: startPos, visible: true });
      }
    }

    const saved = saveWatchProgress({
      tmdbId: String(tmdbId),
      mediaType: isSeries ? 'tv' : 'movie',
      title,
      season: season ? String(season) : undefined,
      episode: episode != null ? Number(episode) : undefined,
      posterPath,
      backdropPath,
      progressSeconds: startPos ?? previous?.progressSeconds,
      durationSeconds: previous?.durationSeconds,
    });
    pushWatchItemToServer(saved);
  }, [isOpen, isTrailer, user, tmdbId, isSeries, season, episode, title, posterPath, backdropPath]);

  // Authorize stream on the server whenever modal opens for an authenticated user
  useEffect(() => {
    if (!isOpen || !contentType || isTrailer) return;

    if (authLoading) return;
    if (!user) {
      setAuthorizedUrl(null);
      setAuthorizingStream(false);
      return;
    }

    const controller = new AbortController();
    setAuthorizingStream(true);
    setAuthError(null);
    setAuthorizedUrl(null);
    setHasFrameError(false);

    (async () => {
      try {
        const res = await fetch('/api/stream/authorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tmdbId,
            mediaType: isSeries ? 'tv' : 'movie',
            title,
            season: activeSeasonRef.current ?? (season ? String(season) : undefined),
            episode: activeEpisodeRef.current ?? (episode != null ? Number(episode) : undefined),
            serverId: activeServer.id,
            startTime: resumeStartTime,
            subtitleUrl,
          }),
          cache: 'no-store',
          signal: controller.signal,
        });

        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (res.status === 401 || res.status === 403) {
          setAuthError(data?.message || 'Session expired. Please sign in again.');
          setAuthorizedUrl(null);
          await refreshAuth();
          return;
        }

        if (!res.ok || !data?.authorized || !data?.embedUrl) {
          throw new Error(data?.message || 'Failed to authorize stream.');
        }

        watchLogIdRef.current = typeof data.watchLogId === 'number' ? data.watchLogId : null;
        lastServerSyncAtRef.current = Date.now();
        setAuthorizedUrl(String(data.embedUrl));
        setIsLoading(true);
      } catch (err) {
        if (controller.signal.aborted) return;
        setAuthError(err instanceof Error ? err.message : 'Unable to reach server.');
      } finally {
        if (!controller.signal.aborted) {
          setAuthorizingStream(false);
        }
      }
    })();

    return () => controller.abort();
  }, [
    isOpen,
    contentType,
    isTrailer,
    authLoading,
    user,
    tmdbId,
    isSeries,
    title,
    season,
    episode,
    activeServer.id,
    resumeStartTime,
    subtitleUrl,
    reloadKey,
    refreshAuth,
  ]);

  useEffect(() => {
    if (!isOpen || !embedUrl) return;
    setIsLoading(true);
    setHasFrameError(false);
  }, [isOpen, embedUrl, reloadKey]);

  // Auto-dismiss resume notice after 8 seconds
  useEffect(() => {
    if (!resumeNotice?.visible) return;
    const timer = setTimeout(() => {
      setResumeNotice((prev) => (prev ? { ...prev, visible: false } : null));
    }, 8000);
    return () => clearTimeout(timer);
  }, [resumeNotice?.visible]);

  // Auto-dismiss server failover notice after 10 seconds
  useEffect(() => {
    if (!fallbackNotice?.visible) return;
    const timer = setTimeout(() => {
      setFallbackNotice((prev) => (prev ? { ...prev, visible: false } : null));
    }, 10000);
    return () => clearTimeout(timer);
  }, [fallbackNotice?.visible]);

  const switchToBackupServer = useCallback((failedId?: string) => {
    const currentId = failedId || selectedServerRef.current;
    failedServersRef.current.add(currentId);

    const enabledById = new Map(
      STREAM_SERVERS.filter((s) => !s.disabled).map((s) => [s.id, s])
    );
    const orderedCandidates = FALLBACK_SERVER_PRIORITY.map((id) => enabledById.get(id)).filter(
      (s): s is (typeof STREAM_SERVERS)[number] => Boolean(s && s.id !== currentId)
    );

    if (orderedCandidates.length === 0) return;

    let next = orderedCandidates.find((s) => !failedServersRef.current.has(s.id));
    if (!next) {
      failedServersRef.current = new Set([currentId]);
      next = orderedCandidates[0];
    }

    if (latestProgressRef.current !== null && latestProgressRef.current > 5) {
      setResumeStartTime(latestProgressRef.current);
    }

    const fromLabel =
      STREAM_SERVERS.find((s) => s.id === currentId)?.label || currentId;

    selectedServerRef.current = next.id;
    setSelectedServer(next.id);
    setShowSubPanel(false);
    setFallbackNotice({
      fromLabel,
      toLabel: next.label,
      visible: true,
    });
  }, []);

  // Listen for progress updates and in-embed episode changes from iframe postMessage
  useEffect(() => {
    if (!isOpen || isTrailer || !tmdbId) return;

    let lastSavedTime = 0;

    const handleEpisodeSwitch = (nextSeason: string, nextEpisode: number) => {
      const prevSeason = activeSeasonRef.current;
      const prevEpisode = activeEpisodeRef.current;
      if (prevSeason === nextSeason && prevEpisode === nextEpisode) return;

      // Flush final progress for previous episode before switching state
      if (latestProgressRef.current && latestProgressRef.current > 0) {
        flushServerProgress(latestProgressRef.current, latestDurationRef.current);
      }

      activeSeasonRef.current = nextSeason;
      activeEpisodeRef.current = nextEpisode;
      setActiveSeason(nextSeason);
      setActiveEpisode(nextEpisode);
      latestProgressRef.current = 0;
      latestDurationRef.current = null;
      lastSavedTime = 0;
      setResumeNotice(null);

      const saved = saveWatchProgress({
        tmdbId: String(tmdbId),
        mediaType: 'tv',
        title,
        season: nextSeason,
        episode: nextEpisode,
        posterPath,
        backdropPath,
        progressSeconds: 0,
      });

      if (user) {
        pushWatchItemToServer(saved);
        fetch('/api/watch/episode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tmdbId: String(tmdbId),
            title,
            season: nextSeason,
            episode: nextEpisode,
            serverId: activeServer.id,
          }),
          keepalive: true,
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && typeof data.watchLogId === 'number') {
              watchLogIdRef.current = data.watchLogId;
            }
          })
          .catch(() => {});
      }
    };

    const onMessage = (event: MessageEvent) => {
      try {
        const payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!payload || typeof payload !== 'object') return;

        const rawSeason = payload.season ?? payload.data?.season;
        const rawEpisode = payload.episode ?? payload.data?.episode;
        const msgSeason =
          rawSeason != null && String(rawSeason).trim() ? String(rawSeason).trim() : undefined;
        const msgEpisode =
          rawEpisode != null && Number.isFinite(Number(rawEpisode)) && Number(rawEpisode) > 0
            ? Math.floor(Number(rawEpisode))
            : undefined;

        if (payload.type === 'SARUI_EMBED_UNAVAILABLE') {
          if (selectedServerRef.current === 'server1' && !failedServersRef.current.has('server1')) {
            switchToBackupServer('server1');
          }
          return;
        }

        if (payload.type === 'SARUI_SWITCH_SERVER_REQUEST') {
          if (
            isSeries &&
            msgSeason &&
            msgEpisode != null &&
            (msgSeason !== activeSeasonRef.current || msgEpisode !== activeEpisodeRef.current)
          ) {
            handleEpisodeSwitch(msgSeason, msgEpisode);
          }
          switchToBackupServer();
          return;
        }

        const isExplicitEpisodeChange =
          payload.type === 'SARUI_EPISODE_CHANGE' ||
          payload.type === 'EPISODE_CHANGE' ||
          payload.event === 'episode_change';

        if (isSeries && msgSeason && msgEpisode != null) {
          if (
            isExplicitEpisodeChange ||
            msgSeason !== activeSeasonRef.current ||
            msgEpisode !== activeEpisodeRef.current
          ) {
            handleEpisodeSwitch(msgSeason, msgEpisode);
          }
        }

        if (isExplicitEpisodeChange) return;

        const current =
          payload.currentTime ??
          payload.data?.currentTime ??
          payload.time ??
          payload.progress;
        const duration =
          payload.duration ??
          payload.data?.duration ??
          payload.totalDuration;

        if (typeof current === 'number' && !isNaN(current) && current > 0) {
          latestProgressRef.current = Math.floor(current);
          if (typeof duration === 'number' && duration > 0) {
            latestDurationRef.current = Math.floor(duration);
          }

          const isImmediateEvent =
            payload.event === 'pause' ||
            payload.type === 'PAUSE' ||
            payload.event === 'seek' ||
            payload.event === 'jump' ||
            payload.event === 'unload' ||
            payload.event === 'ended';

          if (Math.abs(current - lastSavedTime) >= 3 || isImmediateEvent) {
            lastSavedTime = current;
            saveWatchProgress({
              tmdbId: String(tmdbId),
              mediaType: isSeries ? 'tv' : 'movie',
              title,
              season: activeSeasonRef.current,
              episode: activeEpisodeRef.current,
              posterPath,
              backdropPath,
              progressSeconds: Math.floor(current),
              durationSeconds:
                typeof duration === 'number' && duration > 0 ? Math.floor(duration) : undefined,
            });
          }

          const now = Date.now();
          if (isImmediateEvent || now - lastServerSyncAtRef.current >= 15_000) {
            lastServerSyncAtRef.current = now;
            flushServerProgress(current, typeof duration === 'number' ? duration : null);
          }
        }
      } catch {
        // Non-JSON or foreign postMessage
      }
    };

    const onBeforeUnload = () => {
      if (latestProgressRef.current && latestProgressRef.current > 0) {
        flushServerProgress(latestProgressRef.current, latestDurationRef.current);
      }
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (latestProgressRef.current && latestProgressRef.current > 0) {
        flushServerProgress(latestProgressRef.current, latestDurationRef.current);
      }
    };
  }, [isOpen, isTrailer, tmdbId, isSeries, title, posterPath, backdropPath, user, activeServer.id, flushServerProgress, switchToBackupServer]);

  const requestClose = () => {
    if (latestProgressRef.current && latestProgressRef.current > 0) {
      flushServerProgress(latestProgressRef.current, latestDurationRef.current);
    }
    if (onClose) onClose();
    else dialogRef.current?.close();
  };

  const reloadPlayer = () => {
    setHasFrameError(false);
    setIsLoading(true);
    setReloadKey((current) => current + 1);
  };

  const uploadSubtitle = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError('');
    if (!/\.(srt|vtt)$/i.test(file.name)) {
      setUploadError('Please use a .srt or .vtt subtitle file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setUploadError('Maximum subtitle file size is 2 MB.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    setIsUploadingSub(true);

    try {
      const response = await fetch('/api/upload-subtitle', {
        method: 'POST',
        body: formData,
      });
      const data: { url?: unknown; error?: string } = await response.json();
      if (!response.ok || typeof data.url !== 'string' || !data.url) {
        throw new Error(data.error || 'Failed to upload file.');
      }
      setSubtitleUrl(data.url);
      setSubtitleFileName(file.name);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Subtitle upload failed.');
    } finally {
      setIsUploadingSub(false);
    }
  };

  const showLoginOverlay = !isTrailer && !authLoading && !user;

  return (
    <dialog
      ref={dialogRef}
      id={id}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) requestClose();
      }}
      className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-hidden border-0 bg-[#101010] p-0 text-white shadow-2xl outline-none backdrop:bg-black/85 backdrop:backdrop-blur-[3px] open:flex open:flex-col sm:h-auto sm:max-h-[94dvh] sm:w-[calc(100vw-48px)] sm:max-w-[1240px] sm:rounded-xl sm:border sm:border-white/[0.10]"
    >
      <header className="flex min-h-[72px] shrink-0 items-center justify-between gap-4 px-5 sm:px-7">
        <div className="min-w-0">
          <h2
            id={`${id}-title`}
            className="truncate text-[17px] font-medium tracking-[-0.025em] text-white/95 sm:text-[19px]"
          >
            {title}
          </h2>
          <p className="mt-0.5 text-[12px] text-white/40">
            {isTrailer
              ? 'Trailer'
              : isSeries && activeSeason && activeEpisode != null
                ? `Season ${activeSeason} · Episode ${activeEpisode}`
                : 'Now watching'}
          </p>
        </div>
        <button className={controlButton} type="button" onClick={requestClose} aria-label="Close player">
          <X size={20} strokeWidth={1.7} />
        </button>
      </header>

      <section className="relative flex min-h-0 flex-1 items-center justify-center bg-black sm:flex-none">
        <div className="relative aspect-video w-full max-h-[calc(100dvh-176px)] overflow-hidden bg-black sm:max-h-[min(72dvh,760px)]">
          {resumeNotice && resumeNotice.visible && user && (
            <div className="absolute left-3 top-3 z-30 flex items-center gap-2 rounded-xl border border-white/15 bg-black/85 px-3 py-1.5 text-[11px] font-medium text-white shadow-xl backdrop-blur-md sm:px-3.5 sm:py-2 sm:text-xs">
              <span>Resuming from {formatProgressTime(resumeNotice.seconds)}</span>
              <span className="text-white/30">•</span>
              <button
                type="button"
                onClick={() => {
                  setResumeStartTime(0);
                  latestProgressRef.current = 0;
                  setResumeNotice(null);
                  reloadPlayer();
                }}
                className="cursor-pointer text-rose-400 underline underline-offset-2 transition-colors hover:text-rose-300"
              >
                Start from beginning
              </button>
              <button
                type="button"
                onClick={() => setResumeNotice(null)}
                className="ml-1 cursor-pointer text-white/50 hover:text-white"
                aria-label="Dismiss notice"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {fallbackNotice && fallbackNotice.visible && user && (
            <div className="absolute right-3 top-3 z-30 flex items-center gap-2 rounded-xl border border-amber-400/25 bg-black/85 px-3 py-1.5 text-[11px] font-medium text-white shadow-xl backdrop-blur-md sm:px-3.5 sm:py-2 sm:text-xs">
              <span>
                {fallbackNotice.fromLabel} unavailable — switched to {fallbackNotice.toLabel}
              </span>
              <span className="text-white/30">•</span>
              <button
                type="button"
                onClick={() => switchToBackupServer()}
                className="cursor-pointer text-amber-300 underline underline-offset-2 transition-colors hover:text-amber-200"
              >
                Try next server
              </button>
              <button
                type="button"
                onClick={() => setFallbackNotice(null)}
                className="ml-1 cursor-pointer text-white/50 hover:text-white"
                aria-label="Dismiss failover notice"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {showLoginOverlay ? (
            <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/95 p-4">
              <LoginModal
                inline
                isOpen={true}
                initialMessage={authError}
                onSuccess={() => {
                  setAuthError(null);
                  void refreshAuth();
                }}
              />
            </div>
          ) : (
            <>
              {isOpen && embedUrl && (
                <iframe
                  key={`${activeServer.id}-${tmdbId}-${season || '1'}-${episode || '1'}-${contentType}-${reloadKey}-${sandbox || 'compatible'}`}
                  src={embedUrl}
                  title={`${title} — ${isTrailer ? 'trailer' : 'video'}`}
                  className="absolute inset-0 h-full w-full border-0"
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope"
                  allowFullScreen
                  sandbox={sandbox}
                  referrerPolicy={
                    isTrailer ? 'strict-origin-when-cross-origin' : activeServer.referrerPolicy
                  }
                  onLoad={() => {
                    setIsLoading(false);
                    setHasFrameError(false);
                  }}
                  onError={() => {
                    setIsLoading(false);
                    setHasFrameError(true);
                  }}
                />
              )}

              {isOpen && (authorizingStream || authLoading || (embedUrl && isLoading)) && (
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#070707]" role="status" aria-label="Loading video">
                  <LoaderCircle className="h-7 w-7 animate-spin text-white/75" />
                  {authorizingStream && (
                    <span className="text-xs text-white/50">Verifying stream access...</span>
                  )}
                </div>
              )}

              {!authorizingStream && !authLoading && (!embedUrl || hasFrameError || authError) && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/90 px-6 text-center">
                  <p className="text-[15px] font-medium text-white/85">
                    {isTrailer ? 'Trailer not available' : authError || 'Video cannot be displayed'}
                  </p>
                  <p className="max-w-xs text-[13px] leading-6 text-white/45">
                    {isTrailer
                      ? 'Trailer is not yet available for this title.'
                      : 'Try reloading or select a different server.'}
                  </p>
                  {!isTrailer && (
                    <button
                      type="button"
                      onClick={reloadPlayer}
                      className="mt-2 border-b border-white/40 pb-1 text-[13px] text-white/85 hover:border-white"
                    >
                      Try again
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {!isTrailer && (
        <footer className="shrink-0 border-t border-white/[0.08] bg-[#101010]">
          <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <label
                htmlFor={`${id}-server`}
                className="shrink-0 text-[12px] text-white/45"
              >
                Server
              </label>
              <div className="relative">
                <select
                  id={`${id}-server`}
                  value={activeServer.id}
                  onChange={(event) => {
                    if (latestProgressRef.current !== null && latestProgressRef.current > 5) {
                      setResumeStartTime(latestProgressRef.current);
                    }
                    setSelectedServer(event.target.value);
                    setShowSubPanel(false);
                  }}
                  className="h-10 min-w-[148px] appearance-none rounded-md border border-white/[0.12] bg-[#1b1b1b] py-2 pl-3 pr-9 text-[13px] font-medium text-white/90 outline-none transition-colors hover:border-white/25 focus-visible:border-white/50"
                >
                  {STREAM_SERVERS.map((server) => (
                    <option key={server.id} value={server.id} disabled={server.disabled}>
                      {server.label}{server.disabled ? ' (Unavailable)' : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/45"
                  size={14}
                  strokeWidth={1.6}
                />
              </div>

              {user && (
                <div className="hidden items-center gap-2 border-l border-white/10 pl-3 sm:flex">
                  {user.role === 'admin' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                      <ShieldCheck size={12} className="text-amber-400" />
                      Admin · @{user.username}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                      <UserCheck size={12} className="text-emerald-400" />
                      @{user.username} · {remainingSeconds !== null ? formatDuration(remainingSeconds) : 'Active'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
                    title="Sign out"
                  >
                    <LogOut size={12} />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1">
              {activeServer.supportsSubtitle && (
                <button
                  type="button"
                  onClick={() => setShowSubPanel((value) => !value)}
                  aria-expanded={showSubPanel}
                  className={`inline-flex h-10 items-center gap-2 rounded-md px-3 text-[12px] transition-colors hover:bg-white/[0.07] ${
                    showSubPanel || subtitleUrl ? 'text-white' : 'text-white/55'
                  }`}
                >
                  <Captions size={17} strokeWidth={1.6} />
                  Subtitle
                  {subtitleUrl && <Check size={13} strokeWidth={2} aria-label="Active" />}
                </button>
              )}
              {activeServer.supportsSandbox && (
                <button
                  type="button"
                  aria-pressed={restrictPopups}
                  onClick={() => setRestrictPopups((value) => !value)}
                  title="Block popups from this player (compatibility mode may be needed)"
                  className={`inline-flex h-10 items-center gap-2 rounded-md px-3 text-[12px] transition-colors hover:bg-white/[0.07] ${
                    restrictPopups ? 'text-white' : 'text-white/45'
                  }`}
                >
                  <Shield size={16} strokeWidth={1.7} />
                  <span className="hidden sm:inline">Block popups</span>
                  <span className="sm:hidden">Protection</span>
                  <span className="text-white/40">{restrictPopups ? 'On' : 'Off'}</span>
                </button>
              )}
              <button
                type="button"
                className={controlButton}
                title="Reload video"
                aria-label="Reload video"
                onClick={reloadPlayer}
              >
                <RefreshCw size={17} strokeWidth={1.7} />
              </button>
            </div>
          </div>

          {activeServer.supportsSubtitle && showSubPanel && (
            <div className="border-t border-white/[0.08] px-5 py-4 sm:px-7">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-white/90">Custom subtitle</p>
                  <p className="mt-1 truncate text-[12px] text-white/40">
                    {subtitleFileName || 'Select a .srt or .vtt file for this video.'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".srt,.vtt"
                    className="sr-only"
                    tabIndex={-1}
                    onChange={uploadSubtitle}
                  />
                  {subtitleUrl && (
                    <button
                      type="button"
                      className="text-[12px] text-white/45 underline underline-offset-4 hover:text-white"
                      onClick={() => {
                        setSubtitleUrl(null);
                        setSubtitleFileName('');
                        setUploadError('');
                      }}
                    >
                      Remove
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isUploadingSub}
                    className="inline-flex h-9 min-w-[110px] items-center justify-center rounded-md border border-white/20 bg-white/[0.09] px-4 text-[12px] font-medium text-white transition-colors hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-50"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {isUploadingSub ? 'Uploading…' : subtitleUrl ? 'Change file' : 'Choose file'}
                  </button>
                </div>
              </div>
              {uploadError && <p role="alert" className="mt-3 text-[12px] text-rose-300">{uploadError}</p>}
            </div>
          )}
        </footer>
      )}
    </dialog>
  );
};

export default Modal;
