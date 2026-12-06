import { NextRequest, NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2/promise';
import { ensureDbInitialized } from '@/lib/db';
import { clearSessionCookie, getAuthenticatedSession } from '@/lib/auth';
import { buildAuthorizedEmbedUrl } from '@/lib/streamServers.server';
import {
  detectAccountSharing,
  getClientIp,
  getUserAgent,
  logAuditEvent,
} from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);
  const path = req.nextUrl.pathname;

  try {
    const body = await req.json().catch(() => ({}));
    const tmdbId = typeof body?.tmdbId === 'string' || typeof body?.tmdbId === 'number'
      ? String(body.tmdbId).trim()
      : '';
    const mediaType = body?.mediaType === 'tv' ? 'tv' : 'movie';
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 250) : '';
    const season = body?.season != null ? String(body.season).trim().slice(0, 16) : undefined;
    const episode = body?.episode != null && !Number.isNaN(Number(body.episode))
      ? Math.max(0, Math.floor(Number(body.episode)))
      : undefined;
    const serverId = typeof body?.serverId === 'string' ? body.serverId.trim() : 'server1';
    const startTime = typeof body?.startTime === 'number' && Number.isFinite(body.startTime)
      ? Math.max(0, Math.floor(body.startTime))
      : null;
    const subtitleUrl = typeof body?.subtitleUrl === 'string' ? body.subtitleUrl.trim() : null;

    const session = await getAuthenticatedSession(req);
    if (!session.authenticated) {
      await logAuditEvent({
        eventType: 'watch_unauthorized',
        severity: 'warn',
        isAnomaly: true,
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Unauthorized playback attempt (${session.reason}) for ${mediaType} ${tmdbId || '-'} "${title || '-'}"`,
      });
      const res = NextResponse.json(
        {
          authorized: false,
          reason: session.reason,
          message:
            session.reason === 'expired'
              ? 'Your account has expired. Please sign in again or contact an administrator.'
              : session.reason === 'disabled'
              ? 'Your account has been disabled by an administrator.'
              : 'Please sign in to watch this title.',
        },
        { status: 401 }
      );
      if (session.reason !== 'missing') clearSessionCookie(res);
      return res;
    }

    if (!tmdbId) {
      return NextResponse.json(
        { authorized: false, message: 'tmdbId is required.' },
        { status: 400 }
      );
    }

    const { user } = session;

    await detectAccountSharing(user.id, user.username, user.maxDevices, ip, ua, path);

    const { server, embedUrl } = buildAuthorizedEmbedUrl(serverId, {
      isSeries: mediaType === 'tv',
      tmdbId,
      season,
      episode,
      title: title || `TMDB ${tmdbId}`,
      subtitleUrl,
      startTime,
    });

    const pool = await ensureDbInitialized();
    const [insertRes] = await pool.query<ResultSetHeader>(
      `INSERT INTO watch_logs
         (user_id, username, tmdb_id, media_type, title, season, episode, server_id, progress_seconds, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id,
        user.username,
        tmdbId.slice(0, 32),
        mediaType,
        (title || `TMDB ${tmdbId}`).slice(0, 255),
        mediaType === 'tv' && season ? season : null,
        mediaType === 'tv' && episode != null ? episode : null,
        server.id.slice(0, 32),
        startTime ?? 0,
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
      detail: `Played ${mediaType.toUpperCase()} "${title || tmdbId}" (${tmdbId}${mediaType === 'tv' && season ? ` S${season}E${episode ?? 1}` : ''}) via ${server.id}`,
    });

    return NextResponse.json({
      authorized: true,
      watchLogId: Number(insertRes.insertId),
      embedUrl,
      serverId: server.id,
      referrerPolicy: server.referrerPolicy,
      supportsSandbox: Boolean(server.supportsSandbox),
      supportsSubtitle: Boolean(server.supportsSubtitle),
      user,
    });
  } catch (err) {
    console.error('[api/stream/authorize] Error:', err);
    return NextResponse.json(
      { authorized: false, message: 'Failed to authorize stream playback.' },
      { status: 500 }
    );
  }
}
