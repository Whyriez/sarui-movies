export interface WatchHistoryItem {
  id: string; // e.g. "movie-533535" or "tv-66732"
  tmdbId: string;
  mediaType: 'movie' | 'tv' | 'anime';
  title: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  season?: string;
  episode?: number;
  episodeTitle?: string;
  progressSeconds?: number;
  durationSeconds?: number;
  lastWatchedAt: number; // Unix timestamp in ms
}

const STORAGE_KEY = 'sarui_watch_history';
export const WATCH_HISTORY_EVENT = 'sarui_watch_history_changed';
export const MAX_HISTORY_ITEMS = 40;

function canonicalHistoryId(item: Pick<WatchHistoryItem, 'id' | 'mediaType' | 'tmdbId'>): string {
  return item.id || `${item.mediaType}-${item.tmdbId}`;
}

/**
 * Merge local and remote watch history lists, deduplicating by item id,
 * picking the most recent entry, preserving metadata, and keeping the higher
 * progress when timestamps for the same episode/movie are within 60 seconds.
 */
export function mergeWatchHistoryLists(
  local: WatchHistoryItem[],
  remote: WatchHistoryItem[]
): WatchHistoryItem[] {
  const byId = new Map<string, WatchHistoryItem>();

  const combineTwo = (a: WatchHistoryItem, b: WatchHistoryItem): WatchHistoryItem => {
    const aTime = Number(a.lastWatchedAt) || 0;
    const bTime = Number(b.lastWatchedAt) || 0;
    const newer = aTime >= bTime ? a : b;
    const older = aTime >= bTime ? b : a;

    const sameEpisodeOrMovie =
      newer.mediaType === 'movie'
        ? older.mediaType === 'movie'
        : String(newer.season ?? '') === String(older.season ?? '') &&
          Number(newer.episode ?? -1) === Number(older.episode ?? -1);

    let progressSeconds = newer.progressSeconds;
    if (sameEpisodeOrMovie && Math.abs(aTime - bTime) <= 60_000) {
      if (newer.progressSeconds !== undefined || older.progressSeconds !== undefined) {
        progressSeconds = Math.max(newer.progressSeconds ?? 0, older.progressSeconds ?? 0);
      }
    }

    return {
      ...newer,
      id: canonicalHistoryId(newer),
      posterPath: newer.posterPath !== undefined && newer.posterPath !== null ? newer.posterPath : older.posterPath,
      backdropPath:
        newer.backdropPath !== undefined && newer.backdropPath !== null
          ? newer.backdropPath
          : older.backdropPath,
      episodeTitle: newer.episodeTitle || older.episodeTitle,
      durationSeconds: newer.durationSeconds ?? older.durationSeconds,
      progressSeconds,
      lastWatchedAt: Math.max(aTime, bTime),
    };
  };

  for (const item of [...remote, ...local]) {
    if (!item || typeof item.tmdbId !== 'string' || typeof item.title !== 'string') continue;
    const key = canonicalHistoryId(item);
    const normalized: WatchHistoryItem = { ...item, id: key };
    const existing = byId.get(key);
    byId.set(key, existing ? combineTwo(existing, normalized) : normalized);
  }

  return Array.from(byId.values())
    .sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0))
    .slice(0, MAX_HISTORY_ITEMS);
}

/**
 * Retrieve the full watch history list from localStorage.
 */
export function getWatchHistory(): WatchHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) => item && typeof item.tmdbId === 'string' && typeof item.title === 'string'
    );
  } catch {
    return [];
  }
}

/**
 * Replace localStorage watch history and notify listeners.
 */
export function replaceWatchHistoryLocal(items: WatchHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = items.slice(0, MAX_HISTORY_ITEMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT, { detail: { synced: true } }));
  } catch (err) {
    console.error('Failed to replace local watch history:', err);
  }
}

/**
 * Get a single watch item by tmdbId and optional mediaType.
 */
export function getWatchItem(
  tmdbId: string | number,
  mediaType?: 'movie' | 'tv' | 'anime'
): WatchHistoryItem | null {
  const history = getWatchHistory();
  const idStr = String(tmdbId);
  return (
    history.find(
      (item) => item.tmdbId === idStr && (!mediaType || item.mediaType === mediaType)
    ) || null
  );
}

/**
 * Check if a specific episode of a series was watched.
 */
export function isEpisodeWatched(
  tmdbId: string | number,
  season: string | number,
  episode: number
): boolean {
  const item = getWatchItem(tmdbId);
  if (!item) return false;
  if (item.season === String(season)) {
    return item.episode != null && item.episode >= episode;
  }
  return false;
}

/**
 * Save or update an item's progress in local watch history.
 */
export function saveWatchProgress(
  data: Omit<WatchHistoryItem, 'id' | 'lastWatchedAt'> & {
    id?: string;
    lastWatchedAt?: number;
  }
): WatchHistoryItem {
  if (typeof window === 'undefined') {
    return {
      ...data,
      id: data.id || `${data.mediaType}-${data.tmdbId}`,
      lastWatchedAt: data.lastWatchedAt || Date.now(),
    };
  }

  const history = getWatchHistory();
  const id = data.id || `${data.mediaType}-${data.tmdbId}`;
  const now = data.lastWatchedAt || Date.now();

  const existingIndex = history.findIndex(
    (item) => item.id === id || (item.tmdbId === String(data.tmdbId) && item.mediaType === data.mediaType)
  );

  const existing = existingIndex >= 0 ? history[existingIndex] : null;

  const updatedItem: WatchHistoryItem = {
    id,
    tmdbId: String(data.tmdbId),
    mediaType: data.mediaType,
    title: data.title || existing?.title || 'Unknown Title',
    posterPath: data.posterPath !== undefined ? data.posterPath : existing?.posterPath,
    backdropPath: data.backdropPath !== undefined ? data.backdropPath : existing?.backdropPath,
    season: data.season !== undefined ? String(data.season) : existing?.season,
    episode: data.episode !== undefined ? Number(data.episode) : existing?.episode,
    episodeTitle: data.episodeTitle || existing?.episodeTitle,
    progressSeconds:
      data.progressSeconds !== undefined
        ? Math.max(0, Math.floor(data.progressSeconds))
        : existing?.progressSeconds,
    durationSeconds:
      data.durationSeconds !== undefined
        ? Math.max(0, Math.floor(data.durationSeconds))
        : existing?.durationSeconds,
    lastWatchedAt: now,
  };

  const filtered = history.filter(
    (item) => item.id !== id && !(item.tmdbId === String(data.tmdbId) && item.mediaType === data.mediaType)
  );
  filtered.unshift(updatedItem);

  const trimmed = filtered.slice(0, MAX_HISTORY_ITEMS);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT, { detail: updatedItem }));
  } catch (err) {
    console.error('Failed to save watch history to localStorage:', err);
  }

  return updatedItem;
}

/**
 * Remove a specific item from watch history by id or tmdbId.
 */
export function removeWatchHistoryItem(idOrTmdbId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const history = getWatchHistory();
    const updated = history.filter(
      (item) => item.id !== idOrTmdbId && item.tmdbId !== idOrTmdbId
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT, { detail: { removedId: idOrTmdbId } }));
  } catch (err) {
    console.error('Failed to remove item from watch history:', err);
  }
}

/**
 * Clear all watch history locally.
 */
export function clearWatchHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT, { detail: { cleared: true } }));
  } catch (err) {
    console.error('Failed to clear watch history:', err);
  }
}

/**
 * Merge localStorage watch history with MySQL server history for the logged-in user.
 */
export async function syncWatchHistoryWithServer(): Promise<WatchHistoryItem[] | null> {
  if (typeof window === 'undefined') return null;
  try {
    const localItems = getWatchHistory();
    const res = await fetch('/api/watch/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'sync', items: localItems }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    if (Array.isArray(data?.items)) {
      replaceWatchHistoryLocal(data.items as WatchHistoryItem[]);
      return data.items as WatchHistoryItem[];
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Push a single watch history update to MySQL in the background.
 */
export function pushWatchItemToServer(item: WatchHistoryItem): void {
  if (typeof window === 'undefined') return;
  try {
    fetch('/api/watch/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item }),
      keepalive: true,
      cache: 'no-store',
    }).catch(() => {});
  } catch {}
}

/**
 * Remove a watch history item locally and optionally from MySQL.
 */
export function removeWatchHistoryItemSynced(idOrTmdbId: string, synced: boolean): void {
  removeWatchHistoryItem(idOrTmdbId);
  if (!synced || typeof window === 'undefined') return;
  fetch(`/api/watch/history?id=${encodeURIComponent(idOrTmdbId)}`, {
    method: 'DELETE',
    cache: 'no-store',
  }).catch(() => {});
}

/**
 * Clear all watch history locally and optionally from MySQL.
 */
export function clearWatchHistorySynced(synced: boolean): void {
  clearWatchHistory();
  if (!synced || typeof window === 'undefined') return;
  fetch('/api/watch/history?all=1', {
    method: 'DELETE',
    cache: 'no-store',
  }).catch(() => {});
}

/**
 * Format playback progress seconds into a readable string (e.g. "14:20" or "1:24:05").
 */
export function formatProgressTime(seconds: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const totalSecs = Math.floor(seconds);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;

  if (hrs > 0) {
    return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

/**
 * Format relative time (e.g. "Just now", "25m ago", "2h ago", "Yesterday").
 */
export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
