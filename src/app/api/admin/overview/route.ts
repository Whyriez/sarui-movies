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

    const [auditTodayRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS trafficToday,
         SUM(CASE WHEN event_type = 'page_visit' THEN 1 ELSE 0 END) AS pageViewsToday,
         COUNT(DISTINCT NULLIF(ip_address, 'unknown')) AS uniqueIpsToday,
         SUM(CASE WHEN is_anomaly = 1 THEN 1 ELSE 0 END) AS anomaliesToday
       FROM audit_logs
       WHERE created_at >= CAST(UTC_DATE() AS DATETIME)`
    );

    const [watchTodayRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS watchesToday
       FROM watch_logs
       WHERE started_at >= CAST(UTC_DATE() AS DATETIME)`
    );

    const [userStatsRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS totalUsers,
         SUM(CASE WHEN is_active = 1 AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP()) THEN 1 ELSE 0 END) AS activeUsers,
         SUM(CASE WHEN is_active = 1 AND expires_at IS NOT NULL AND expires_at <= UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS expiredUsers,
         SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS disabledUsers
       FROM users`
    );

    const [activeSessionRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS activeSessionsNow
       FROM user_sessions
       WHERE revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()
         AND last_seen_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 MINUTE)`
    );

    const [hourlyAuditRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATE_FORMAT(created_at, '%Y-%m-%dT%H:00:00Z') AS bucketIso,
         SUM(CASE WHEN event_type = 'page_visit' THEN 1 ELSE 0 END) AS visits,
         SUM(CASE WHEN is_anomaly = 1 THEN 1 ELSE 0 END) AS anomalies,
         COUNT(*) AS totalEvents
       FROM audit_logs
       WHERE created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 23 HOUR)
       GROUP BY bucketIso
       ORDER BY bucketIso ASC`
    );

    const [hourlyWatchRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATE_FORMAT(started_at, '%Y-%m-%dT%H:00:00Z') AS bucketIso,
         COUNT(*) AS watches
       FROM watch_logs
       WHERE started_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 23 HOUR)
       GROUP BY bucketIso
       ORDER BY bucketIso ASC`
    );

    const auditMap = new Map<string, { visits: number; anomalies: number; totalEvents: number }>();
    for (const r of hourlyAuditRows) {
      auditMap.set(String(r.bucketIso), {
        visits: Number(r.visits || 0),
        anomalies: Number(r.anomalies || 0),
        totalEvents: Number(r.totalEvents || 0),
      });
    }
    const watchMap = new Map<string, number>();
    for (const r of hourlyWatchRows) {
      watchMap.set(String(r.bucketIso), Number(r.watches || 0));
    }

    const nowHour = new Date();
    nowHour.setUTCMinutes(0, 0, 0);
    const hourlyTraffic = [];
    for (let i = 23; i >= 0; i--) {
      const d = new Date(nowHour.getTime() - i * 3600_000);
      const bucketIso = d.toISOString().slice(0, 13) + ':00:00Z';
      const a = auditMap.get(bucketIso);
      hourlyTraffic.push({
        bucketIso,
        visits: a?.visits ?? 0,
        watches: watchMap.get(bucketIso) ?? 0,
        anomalies: a?.anomalies ?? 0,
        totalEvents: a?.totalEvents ?? 0,
      });
    }

    const [topWatchedRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         tmdb_id AS tmdbId,
         media_type AS mediaType,
         MAX(title) AS title,
         COUNT(*) AS watchCount,
         COUNT(DISTINCT user_id) AS uniqueViewers
       FROM watch_logs
       WHERE started_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)
       GROUP BY tmdb_id, media_type
       ORDER BY watchCount DESC
       LIMIT 8`
    );

    const [recentAnomaliesRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, event_type, severity, is_anomaly, user_id, username, ip_address, user_agent, path, detail, created_at
       FROM audit_logs
       WHERE is_anomaly = 1
       ORDER BY created_at DESC, id DESC
       LIMIT 15`
    );

    const [recentWatchesRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, user_id, username, tmdb_id, media_type, title, season, episode, server_id, progress_seconds, duration_seconds, ip_address, user_agent, started_at, updated_at
       FROM watch_logs
       ORDER BY started_at DESC, id DESC
       LIMIT 15`
    );

    const aRow = auditTodayRows[0] || {};
    const wRow = watchTodayRows[0] || {};
    const uRow = userStatsRows[0] || {};
    const sRow = activeSessionRows[0] || {};

    return NextResponse.json({
      stats: {
        trafficToday: Number(aRow.trafficToday || 0),
        pageViewsToday: Number(aRow.pageViewsToday || 0),
        uniqueIpsToday: Number(aRow.uniqueIpsToday || 0),
        watchesToday: Number(wRow.watchesToday || 0),
        anomaliesToday: Number(aRow.anomaliesToday || 0),
        totalUsers: Number(uRow.totalUsers || 0),
        activeUsers: Number(uRow.activeUsers || 0),
        expiredUsers: Number(uRow.expiredUsers || 0),
        disabledUsers: Number(uRow.disabledUsers || 0),
        activeSessionsNow: Number(sRow.activeSessionsNow || 0),
      },
      hourlyTraffic,
      topWatched: topWatchedRows.map((r) => ({
        tmdbId: String(r.tmdbId),
        mediaType: r.mediaType === 'tv' ? 'tv' : 'movie',
        title: String(r.title),
        watchCount: Number(r.watchCount || 0),
        uniqueViewers: Number(r.uniqueViewers || 0),
      })),
      recentAnomalies: recentAnomaliesRows.map((r) => ({
        id: Number(r.id),
        eventType: String(r.event_type),
        severity: String(r.severity),
        isAnomaly: Boolean(r.is_anomaly),
        userId: r.user_id ? Number(r.user_id) : null,
        username: r.username ? String(r.username) : null,
        ipAddress: String(r.ip_address),
        userAgent: r.user_agent ? String(r.user_agent) : null,
        path: r.path ? String(r.path) : null,
        detail: r.detail ? String(r.detail) : null,
        createdAt: toIsoUtc(r.created_at),
      })),
      recentWatches: recentWatchesRows.map((r) => ({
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
    });
  } catch (err) {
    console.error('[api/admin/overview] Error:', err);
    return NextResponse.json({ error: 'Failed to load admin overview.' }, { status: 500 });
  }
}
