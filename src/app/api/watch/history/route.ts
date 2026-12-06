import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized } from '@/lib/db';
import { getAuthenticatedSession } from '@/lib/auth';
import {
  MAX_HISTORY_ITEMS,
  mergeWatchHistoryLists,
  type WatchHistoryItem,
} from '@/lib/watchHistory';

export const dynamic = 'force-dynamic';

function sanitizeItem(raw: unknown): WatchHistoryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const tmdbId =
    typeof obj.tmdbId === 'string' || typeof obj.tmdbId === 'number'
      ? String(obj.tmdbId).trim().slice(0, 32)
      : '';
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 255) : '';
  if (!tmdbId || !title) return null;

  const mediaType: WatchHistoryItem['mediaType'] =
    obj.mediaType === 'tv' ? 'tv' : obj.mediaType === 'anime' ? 'anime' : 'movie';

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 64)
      : `${mediaType}-${tmdbId}`;

  const posterPath =
    typeof obj.posterPath === 'string' && obj.posterPath.trim()
      ? obj.posterPath.trim().slice(0, 255)
      : null;
  const backdropPath =
    typeof obj.backdropPath === 'string' && obj.backdropPath.trim()
      ? obj.backdropPath.trim().slice(0, 255)
      : null;
  const season =
    obj.season != null && String(obj.season).trim()
      ? String(obj.season).trim().slice(0, 16)
      : undefined;
  const episode =
    obj.episode != null && Number.isFinite(Number(obj.episode))
      ? Math.max(0, Math.floor(Number(obj.episode)))
      : undefined;
  const episodeTitle =
    typeof obj.episodeTitle === 'string' && obj.episodeTitle.trim()
      ? obj.episodeTitle.trim().slice(0, 255)
      : undefined;
  const progressSeconds =
    obj.progressSeconds != null && Number.isFinite(Number(obj.progressSeconds))
      ? Math.max(0, Math.floor(Number(obj.progressSeconds)))
      : undefined;
  const durationSeconds =
    obj.durationSeconds != null && Number.isFinite(Number(obj.durationSeconds))
      ? Math.max(1, Math.floor(Number(obj.durationSeconds)))
      : undefined;
  const rawLastWatched = Number(obj.lastWatchedAt);
  const lastWatchedAt =
    Number.isFinite(rawLastWatched) && rawLastWatched > 0
      ? Math.floor(rawLastWatched)
      : Date.now();

  return {
    id,
    tmdbId,
    mediaType,
    title,
    posterPath,
    backdropPath,
    season,
    episode,
    episodeTitle,
    progressSeconds,
    durationSeconds,
    lastWatchedAt,
  };
}

function rowToItem(r: RowDataPacket): WatchHistoryItem {
  return {
    id: String(r.item_id),
    tmdbId: String(r.tmdb_id),
    mediaType:
      r.media_type === 'tv' ? 'tv' : r.media_type === 'anime' ? 'anime' : 'movie',
    title: String(r.title),
    posterPath: r.poster_path ? String(r.poster_path) : null,
    backdropPath: r.backdrop_path ? String(r.backdrop_path) : null,
    season: r.season ? String(r.season) : undefined,
    episode: r.episode != null ? Number(r.episode) : undefined,
    episodeTitle: r.episode_title ? String(r.episode_title) : undefined,
    progressSeconds: r.progress_seconds != null ? Number(r.progress_seconds) : 0,
    durationSeconds: r.duration_seconds != null ? Number(r.duration_seconds) : undefined,
    lastWatchedAt: Number(r.last_watched_at || Date.now()),
  };
}

async function fetchUserHistory(userId: number): Promise<WatchHistoryItem[]> {
  const pool = await ensureDbInitialized();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT item_id, tmdb_id, media_type, title, poster_path, backdrop_path, season, episode, episode_title, progress_seconds, duration_seconds, last_watched_at
     FROM user_watch_history
     WHERE user_id = ?
     ORDER BY last_watched_at DESC
     LIMIT ${MAX_HISTORY_ITEMS}`,
    [userId]
  );
  return rows.map(rowToItem);
}

async function upsertUserHistoryItem(userId: number, item: WatchHistoryItem): Promise<void> {
  const pool = await ensureDbInitialized();
  const progress = item.progressSeconds ?? 0;
  const duration = item.durationSeconds ?? null;
  const poster = item.posterPath ?? null;
  const backdrop = item.backdropPath ?? null;
  const season = item.season ?? null;
  const episode = item.episode ?? null;
  const episodeTitle = item.episodeTitle ?? null;

  await pool.query(
    `INSERT INTO user_watch_history
       (user_id, item_id, tmdb_id, media_type, title, poster_path, backdrop_path, season, episode, episode_title, progress_seconds, duration_seconds, last_watched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       tmdb_id = ?,
       media_type = ?,
       title = ?,
       poster_path = COALESCE(?, poster_path),
       backdrop_path = COALESCE(?, backdrop_path),
       season = ?,
       episode = ?,
       episode_title = COALESCE(?, episode_title),
       progress_seconds = ?,
       duration_seconds = COALESCE(?, duration_seconds),
       last_watched_at = GREATEST(last_watched_at, ?)`,
    [
      userId,
      item.id,
      item.tmdbId,
      item.mediaType,
      item.title,
      poster,
      backdrop,
      season,
      episode,
      episodeTitle,
      progress,
      duration,
      item.lastWatchedAt,
      // UPDATE params:
      item.tmdbId,
      item.mediaType,
      item.title,
      poster,
      backdrop,
      season,
      episode,
      episodeTitle,
      progress,
      duration,
      item.lastWatchedAt,
    ]
  );
}

export async function GET(req: NextRequest) {
  const session = await getAuthenticatedSession(req);
  if (!session.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const items = await fetchUserHistory(session.user.id);
    return NextResponse.json({ items });
  } catch (err) {
    console.error('[api/watch/history GET] Error:', err);
    return NextResponse.json({ error: 'Failed to load watch history.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getAuthenticatedSession(req);
  if (!session.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const userId = session.user.id;

    if (body?.mode === 'sync') {
      const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
      const incoming = rawItems
        .map(sanitizeItem)
        .filter((x: WatchHistoryItem | null): x is WatchHistoryItem => x !== null);

      const remote = await fetchUserHistory(userId);
      const merged = mergeWatchHistoryLists(incoming, remote);

      for (const item of merged) {
        await upsertUserHistoryItem(userId, item);
      }

      if (merged.length > 0) {
        const pool = await ensureDbInitialized();
        const keepIds = merged.map((i) => i.id);
        await pool.query(
          `DELETE FROM user_watch_history WHERE user_id = ? AND item_id NOT IN (?)`,
          [userId, keepIds]
        );
      }

      return NextResponse.json({ synced: true, items: merged });
    }

    const single = sanitizeItem(body?.item ?? body);
    if (!single) {
      return NextResponse.json({ error: 'Invalid watch history item.' }, { status: 400 });
    }

    const remote = await fetchUserHistory(userId);
    const mergedSingle = mergeWatchHistoryLists([single], remote).find((i) => i.id === single.id) || single;
    await upsertUserHistoryItem(userId, mergedSingle);

    return NextResponse.json({ ok: true, item: mergedSingle });
  } catch (err) {
    console.error('[api/watch/history POST] Error:', err);
    return NextResponse.json({ error: 'Failed to sync watch history.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getAuthenticatedSession(req);
  if (!session.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const pool = await ensureDbInitialized();
    const { searchParams } = new URL(req.url);
    const clearAll = searchParams.get('all') === '1';
    const itemId = searchParams.get('id')?.trim();

    if (clearAll) {
      await pool.query('DELETE FROM user_watch_history WHERE user_id = ?', [session.user.id]);
      return NextResponse.json({ ok: true });
    }

    if (itemId) {
      await pool.query(
        'DELETE FROM user_watch_history WHERE user_id = ? AND (item_id = ? OR tmdb_id = ?)',
        [session.user.id, itemId, itemId]
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Missing id or all parameter.' }, { status: 400 });
  } catch (err) {
    console.error('[api/watch/history DELETE] Error:', err);
    return NextResponse.json({ error: 'Failed to delete watch history.' }, { status: 500 });
  }
}
