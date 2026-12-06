import { cookies, headers as nextHeaders } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, formatDateForMysql, toIsoUtc } from './db';
import { generateRawSessionToken, hashSessionToken } from './password';
import { getClientIp, getUserAgent, logAuditEvent } from './audit';

export const SESSION_COOKIE_NAME = 'sarui_session';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  isActive: boolean;
  expiresAt: string | null;
  maxDevices: number;
}

export type SessionResult =
  | { authenticated: true; user: AuthUser; sessionId: string }
  | { authenticated: false; reason: 'missing' | 'invalid' | 'expired' | 'disabled' };

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export function setSessionCookie(res: NextResponse, rawToken: string, expiresAt: Date): void {
  const maxAgeSeconds = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Create a new database-backed session for an authenticated user,
 * enforcing max_devices by revoking the oldest active sessions if exceeded.
 */
export async function createUserSession(
  user: AuthUser,
  ipAddress: string,
  userAgent: string
): Promise<{ rawToken: string; expiresAt: Date }> {
  const pool = await ensureDbInitialized();
  const rawToken = generateRawSessionToken();
  const sessionId = hashSessionToken(rawToken);

  const nowMs = Date.now();
  let sessionExpMs = nowMs + SESSION_DURATION_MS;
  if (user.expiresAt) {
    const userExpMs = new Date(user.expiresAt).getTime();
    if (!Number.isNaN(userExpMs)) {
      sessionExpMs = Math.min(sessionExpMs, userExpMs);
    }
  }
  const expiresAt = new Date(Math.max(nowMs + 60_000, sessionExpMs));

  const maxDevices = Math.max(1, user.maxDevices || 2);

  const [activeSessions] = await pool.query<RowDataPacket[]>(
    `SELECT id
     FROM user_sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()
     ORDER BY last_seen_at ASC, created_at ASC`,
    [user.id]
  );

  if (activeSessions.length >= maxDevices) {
    const overflowCount = activeSessions.length - maxDevices + 1;
    const toRevoke = activeSessions.slice(0, overflowCount).map((row) => String(row.id));
    if (toRevoke.length > 0) {
      await pool.query(
        `UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id IN (?)`,
        [toRevoke]
      );
    }
  }

  await pool.query(
    `INSERT INTO user_sessions (id, user_id, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      sessionId,
      user.id,
      (ipAddress || 'unknown').slice(0, 64),
      userAgent ? userAgent.slice(0, 500) : null,
      formatDateForMysql(expiresAt),
    ]
  );

  return { rawToken, expiresAt };
}

/**
 * Revoke a session by raw cookie token.
 */
export async function revokeSessionByToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  try {
    const pool = await ensureDbInitialized();
    const sessionId = hashSessionToken(rawToken);
    await pool.query(
      `UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, UTC_TIMESTAMP()) WHERE id = ?`,
      [sessionId]
    );
  } catch (err) {
    console.error('[auth] Failed to revoke session:', err);
  }
}

/**
 * Validate a raw session token against MySQL user_sessions & users tables.
 */
export async function getSessionFromToken(
  rawToken: string | undefined,
  context?: { ip?: string; userAgent?: string; path?: string }
): Promise<SessionResult> {
  if (!rawToken) {
    return { authenticated: false, reason: 'missing' };
  }

  const pool = await ensureDbInitialized();
  const sessionId = hashSessionToken(rawToken);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT
       s.id AS session_id,
       s.ip_address AS session_ip,
       s.last_seen_at AS session_last_seen,
       s.expires_at AS session_expires_at,
       s.revoked_at AS session_revoked_at,
       u.id AS user_id,
       u.username,
       u.display_name,
       u.role,
       u.is_active,
       u.expires_at AS user_expires_at,
       u.max_devices
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.id = ?
     LIMIT 1`,
    [sessionId]
  );

  if (rows.length === 0) {
    return { authenticated: false, reason: 'invalid' };
  }

  const row = rows[0];
  if (row.session_revoked_at) {
    return { authenticated: false, reason: 'invalid' };
  }

  const nowMs = Date.now();
  const sessionExpIso = toIsoUtc(row.session_expires_at);
  if (!sessionExpIso || new Date(sessionExpIso).getTime() <= nowMs) {
    return { authenticated: false, reason: 'expired' };
  }

  if (Number(row.is_active) !== 1) {
    return { authenticated: false, reason: 'disabled' };
  }

  const userExpIso = toIsoUtc(row.user_expires_at);
  if (userExpIso && new Date(userExpIso).getTime() <= nowMs) {
    return { authenticated: false, reason: 'expired' };
  }

  const user: AuthUser = {
    id: Number(row.user_id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: Number(row.is_active) === 1,
    expiresAt: userExpIso,
    maxDevices: Number(row.max_devices || 2),
  };

  const currentIp = context?.ip;
  const sessionIp = row.session_ip ? String(row.session_ip) : 'unknown';

  if (currentIp && currentIp !== 'unknown' && sessionIp !== 'unknown' && currentIp !== sessionIp) {
    await logAuditEvent({
      eventType: 'anomaly_multi_ip',
      severity: 'warn',
      isAnomaly: true,
      userId: user.id,
      username: user.username,
      ipAddress: currentIp,
      userAgent: context?.userAgent,
      path: context?.path || 'session_check',
      detail: `Session IP changed from ${sessionIp} to ${currentIp}`,
    });
    await pool.query(
      `UPDATE user_sessions SET ip_address = ?, last_seen_at = UTC_TIMESTAMP() WHERE id = ?`,
      [currentIp.slice(0, 64), sessionId]
    );
  } else {
    const lastSeenIso = toIsoUtc(row.session_last_seen);
    const lastSeenMs = lastSeenIso ? new Date(lastSeenIso).getTime() : 0;
    if (nowMs - lastSeenMs > 60_000) {
      await pool.query(`UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?`, [
        sessionId,
      ]);
    }
  }

  return { authenticated: true, user, sessionId };
}

/**
 * Get authenticated session from an incoming NextRequest.
 */
export async function getAuthenticatedSession(req: NextRequest): Promise<SessionResult> {
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return getSessionFromToken(rawToken, {
    ip: getClientIp(req),
    userAgent: getUserAgent(req),
    path: req.nextUrl.pathname,
  });
}

/**
 * Get authenticated session inside a Next.js Server Component.
 */
export async function getServerComponentSession(): Promise<SessionResult> {
  const cookieStore = cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const headerStore = nextHeaders();
  return getSessionFromToken(rawToken, {
    ip: getClientIp(headerStore),
    userAgent: getUserAgent(headerStore),
    path: '/admin',
  });
}

/**
 * Require an authenticated Admin session for /api/admin/* endpoints.
 * Logs `anomaly_unauthorized_api` on 401/403.
 */
export async function requireAdminSession(
  req: NextRequest
): Promise<{ ok: true; user: AuthUser; sessionId: string } | { ok: false; response: NextResponse }> {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);
  const path = req.nextUrl.pathname;

  const session = await getAuthenticatedSession(req);
  if (!session.authenticated) {
    await logAuditEvent({
      eventType: 'anomaly_unauthorized_api',
      severity: 'critical',
      isAnomaly: true,
      ipAddress: ip,
      userAgent: ua,
      path,
      detail: `Attempted admin endpoint access without a valid session (${session.reason})`,
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized. Please sign in as an administrator.' },
        { status: 401 }
      ),
    };
  }

  if (session.user.role !== 'admin') {
    await logAuditEvent({
      eventType: 'anomaly_unauthorized_api',
      severity: 'critical',
      isAnomaly: true,
      userId: session.user.id,
      username: session.user.username,
      ipAddress: ip,
      userAgent: ua,
      path,
      detail: `Non-admin user (${session.user.username}) attempted to access admin endpoint`,
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden. Administrator privileges required.' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: session.user, sessionId: session.sessionId };
}
