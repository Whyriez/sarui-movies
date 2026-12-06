import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, toIsoUtc } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  try {
    const pool = await ensureDbInitialized();
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30', 10) || 30));
    const offset = (page - 1) * limit;

    const search = (searchParams.get('search') || '').trim();
    const username = (searchParams.get('username') || 'all').trim();
    const mediaType = searchParams.get('mediaType') || 'all';
    const days = searchParams.get('days') || '7';

    const where: string[] = [];
    const params: unknown[] = [];

    if (username && username !== 'all') {
      where.push('username = ?');
      params.push(username);
    }

    if (search) {
      where.push('(username LIKE ? OR title LIKE ? OR ip_address LIKE ? OR tmdb_id LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    if (mediaType === 'movie' || mediaType === 'tv') {
      where.push('media_type = ?');
      params.push(mediaType);
    }

    if (days !== 'all') {
      const daysNum = Math.min(365, Math.max(1, parseInt(days, 10) || 7));
      where.push('started_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)');
      params.push(daysNum);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM watch_logs ${whereSql}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, user_id, username, tmdb_id, media_type, title, season, episode, server_id, progress_seconds, duration_seconds, ip_address, user_agent, started_at, updated_at
       FROM watch_logs
       ${whereSql}
       ORDER BY started_at DESC, id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    return NextResponse.json({
      logs: rows.map((r) => ({
        id: Number(r.id),
        userId: Number(r.user_id),
        username: String(r.username),
        tmdbId: String(r.tmdb_id),
        mediaType: r.media_type === 'tv' ? 'tv' : 'movie',
        title: String(r.title),
        season: r.season ? String(r.season) : null,
        episode: r.episode != null ? Number(r.episode) : null,
        serverId: String(r.server_id),
        progressSeconds: Number(r.progress_seconds || 0),
        durationSeconds: r.duration_seconds != null ? Number(r.duration_seconds) : null,
        ipAddress: String(r.ip_address),
        userAgent: r.user_agent ? String(r.user_agent) : null,
        startedAt: toIsoUtc(r.started_at),
        updatedAt: toIsoUtc(r.updated_at),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    console.error('[api/admin/watch-logs] Error:', err);
    return NextResponse.json({ error: 'Failed to load watch logs.' }, { status: 500 });
  }
}
