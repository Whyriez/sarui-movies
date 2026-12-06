import { NextRequest, NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2/promise';
import { ensureDbInitialized } from '@/lib/db';
import { getAuthenticatedSession } from '@/lib/auth';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);
  const path = req.nextUrl.pathname;

  try {
    const session = await getAuthenticatedSession(req);
    if (!session.authenticated) {
      await logAuditEvent({
        eventType: 'anomaly_unauthorized_api',
        severity: 'warn',
        isAnomaly: true,
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Called /api/watch/episode without a valid session (${session.reason})`,
      });
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const tmdbId =
      typeof body?.tmdbId === 'string' || typeof body?.tmdbId === 'number'
        ? String(body.tmdbId).trim().slice(0, 32)
        : '';
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 255) : '';
    const season = body?.season != null ? String(body.season).trim().slice(0, 16) : null;
    const episode =
      body?.episode != null && Number.isFinite(Number(body.episode))
        ? Math.max(1, Math.floor(Number(body.episode)))
        : null;
    const serverId =
      typeof body?.serverId === 'string' && body.serverId.trim()
        ? body.serverId.trim().slice(0, 32)
        : 'server1';

    if (!tmdbId || !season || episode == null) {
      return NextResponse.json(
        { ok: false, error: 'tmdbId, season, and episode are required.' },
        { status: 400 }
      );
    }

    const { user } = session;
    const pool = await ensureDbInitialized();
    const [insertRes] = await pool.query<ResultSetHeader>(
      `INSERT INTO watch_logs
         (user_id, username, tmdb_id, media_type, title, season, episode, server_id, progress_seconds, ip_address, user_agent)
       VALUES (?, ?, ?, 'tv', ?, ?, ?, ?, 0, ?, ?)`,
      [
        user.id,
        user.username,
        tmdbId,
        title || `TMDB ${tmdbId}`,
        season,
        episode,
        serverId,
        ip.slice(0, 64),
        ua ? ua.slice(0, 500) : null,
      ]
    );

    await logAuditEvent({
      eventType: 'watch_authorized',
      severity: 'info',
      isAnomaly: false,
      userId: user.id,
      username: user.username,
      ipAddress: ip,
      userAgent: ua,
      path,
      detail: `Switched to TV "${title || tmdbId}" (${tmdbId} S${season}E${episode}) via ${serverId}`,
    });

    return NextResponse.json({
      ok: true,
      watchLogId: Number(insertRes.insertId),
    });
  } catch (err) {
    console.error('[api/watch/episode] Error:', err);
    return NextResponse.json({ ok: false, error: 'Failed to log episode change.' }, { status: 500 });
  }
}
