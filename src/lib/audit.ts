import type { NextRequest } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized } from './db';

export type AuditSeverity = 'info' | 'warn' | 'critical';

export interface AuditLogInput {
  eventType: string;
  severity?: AuditSeverity;
  isAnomaly?: boolean;
  userId?: number | null;
  username?: string | null;
  ipAddress: string;
  userAgent?: string | null;
  path?: string | null;
  detail?: string | null;
}

function resolveHeaderSource(reqOrHeaders: NextRequest | Headers): Headers {
  if (reqOrHeaders instanceof Headers) {
    return reqOrHeaders;
  }
  return reqOrHeaders.headers;
}

/**
 * Extract best-effort client IP address from Cloudflare/reverse-proxy headers.
 */
export function getClientIp(reqOrHeaders: NextRequest | Headers): string {
  const headers = resolveHeaderSource(reqOrHeaders);
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  return 'unknown';
}

/**
 * Extract truncated User-Agent string.
 */
export function getUserAgent(reqOrHeaders: NextRequest | Headers): string {
  const headers = resolveHeaderSource(reqOrHeaders);
  return (headers.get('user-agent') || '').slice(0, 500);
}

/**
 * Insert an event into audit_logs safely without throwing on logging failure.
 */
export async function logAuditEvent(input: AuditLogInput): Promise<void> {
  try {
    const pool = await ensureDbInitialized();
    await pool.query(
      `INSERT INTO audit_logs (event_type, severity, is_anomaly, user_id, username, ip_address, user_agent, path, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.eventType.slice(0, 48),
        input.severity || 'info',
        input.isAnomaly ? 1 : 0,
        input.userId ?? null,
        input.username ? input.username.slice(0, 64) : null,
        (input.ipAddress || 'unknown').slice(0, 64),
        input.userAgent ? input.userAgent.slice(0, 500) : null,
        input.path ? input.path.slice(0, 255) : null,
        input.detail ? input.detail.slice(0, 2000) : null,
      ]
    );
  } catch (err) {
    console.error('[audit] Failed to record audit event:', err);
  }
}

/**
 * Count recent failed login attempts from a given IP in the last `windowMinutes`.
 */
export async function countRecentFailedLogins(ipAddress: string, windowMinutes = 15): Promise<number> {
  if (!ipAddress || ipAddress === 'unknown') return 0;
  try {
    const pool = await ensureDbInitialized();
    const safeMinutes = Math.max(1, Math.min(1440, Math.floor(windowMinutes)));
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM audit_logs
       WHERE ip_address = ?
         AND event_type IN ('login_failed', 'login_disabled', 'login_expired')
         AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)`,
      [ipAddress, safeMinutes]
    );
    return Number(rows[0]?.cnt || 0);
  } catch (err) {
    console.error('[audit] Failed to count recent failed logins:', err);
    return 0;
  }
}

/**
 * Detect potential account sharing when a single user account has active sessions or watch logs
 * across more distinct IPs than `maxDevices` within the last 60 minutes.
 */
export async function detectAccountSharing(
  userId: number,
  username: string,
  maxDevices: number,
  currentIp: string,
  userAgent: string,
  path: string
): Promise<{ distinctIps: string[]; exceeded: boolean }> {
  try {
    const pool = await ensureDbInitialized();
    const [sessionIps] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT ip_address
       FROM user_sessions
       WHERE user_id = ?
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()
         AND last_seen_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 MINUTE)`,
      [userId]
    );

    const [watchIps] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT ip_address
       FROM watch_logs
       WHERE user_id = ?
         AND updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 MINUTE)`,
      [userId]
    );

    const ipSet = new Set<string>();
    for (const row of sessionIps) {
      if (row.ip_address && row.ip_address !== 'unknown') ipSet.add(String(row.ip_address));
    }
    for (const row of watchIps) {
      if (row.ip_address && row.ip_address !== 'unknown') ipSet.add(String(row.ip_address));
    }
    if (currentIp && currentIp !== 'unknown') {
      ipSet.add(currentIp);
    }

    const distinctIps = Array.from(ipSet);
    const exceeded = distinctIps.length > Math.max(1, maxDevices);

    if (exceeded) {
      await logAuditEvent({
        eventType: 'anomaly_account_sharing',
        severity: 'critical',
        isAnomaly: true,
        userId,
        username,
        ipAddress: currentIp,
        userAgent,
        path,
        detail: `Account ${username} detected active on ${distinctIps.length} distinct IPs within 60 minutes (max_devices=${maxDevices}): ${distinctIps.join(', ')}`,
      });
    }

    return { distinctIps, exceeded };
  } catch (err) {
    console.error('[audit] Failed to check account sharing:', err);
    return { distinctIps: [], exceeded: false };
  }
}
