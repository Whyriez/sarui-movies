import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, toIsoUtc } from '@/lib/db';
import { normalizeUsername, verifyPassword } from '@/lib/password';
import {
  createUserSession,
  setSessionCookie,
  type AuthUser,
} from '@/lib/auth';
import {
  countRecentFailedLogins,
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
    const rawUsername = typeof body?.username === 'string' ? body.username : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    const username = normalizeUsername(rawUsername);
    if (!username || !password) {
      return NextResponse.json(
        { authenticated: false, message: 'Username and password are required.' },
        { status: 400 }
      );
    }

    const recentFailures = await countRecentFailedLogins(ip, 15);
    if (recentFailures >= 5) {
      await logAuditEvent({
        eventType: 'anomaly_brute_force',
        severity: 'critical',
        isAnomaly: true,
        username,
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `IP temporarily blocked (${recentFailures} failed login attempts within 15 minutes)`,
      });
      return NextResponse.json(
        {
          authenticated: false,
          message: 'Too many failed login attempts. Please try again in 15 minutes.',
        },
        { status: 429 }
      );
    }

    const pool = await ensureDbInitialized();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, username, display_name, password_hash, role, is_active, expires_at, max_devices
       FROM users
       WHERE username = ?
       LIMIT 1`,
      [username]
    );

    if (rows.length === 0) {
      await logAuditEvent({
        eventType: 'login_failed',
        severity: 'warn',
        isAnomaly: true,
        username,
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Login attempt with unregistered username: ${username}`,
      });
      return NextResponse.json(
        { authenticated: false, message: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    const row = rows[0];
    const passwordOk = verifyPassword(password, String(row.password_hash || ''));
    if (!passwordOk) {
      await logAuditEvent({
        eventType: 'login_failed',
        severity: 'warn',
        isAnomaly: true,
        userId: Number(row.id),
        username: String(row.username),
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Invalid password for user ${row.username}`,
      });
      return NextResponse.json(
        { authenticated: false, message: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    if (Number(row.is_active) !== 1) {
      await logAuditEvent({
        eventType: 'login_disabled',
        severity: 'warn',
        isAnomaly: true,
        userId: Number(row.id),
        username: String(row.username),
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Disabled account attempted login: ${row.username}`,
      });
      return NextResponse.json(
        { authenticated: false, message: 'Your account has been disabled by an administrator.' },
        { status: 403 }
      );
    }

    const expiresAtIso = toIsoUtc(row.expires_at);
    if (expiresAtIso && new Date(expiresAtIso).getTime() <= Date.now()) {
      await logAuditEvent({
        eventType: 'login_expired',
        severity: 'warn',
        isAnomaly: true,
        userId: Number(row.id),
        username: String(row.username),
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: `Expired account attempted login: ${row.username} (expired: ${expiresAtIso})`,
      });
      return NextResponse.json(
        {
          authenticated: false,
          message: 'Your account has expired. Please contact an administrator to renew.',
        },
        { status: 403 }
      );
    }

    const user: AuthUser = {
      id: Number(row.id),
      username: String(row.username),
      displayName: String(row.display_name),
      role: row.role === 'admin' ? 'admin' : 'user',
      isActive: true,
      expiresAt: expiresAtIso,
      maxDevices: Number(row.max_devices || 2),
    };

    const { rawToken, expiresAt } = await createUserSession(user, ip, ua);
    await detectAccountSharing(user.id, user.username, user.maxDevices, ip, ua, path);

    await pool.query(
      `UPDATE users SET last_login_at = UTC_TIMESTAMP(), last_login_ip = ? WHERE id = ?`,
      [ip.slice(0, 64), user.id]
    );

    await logAuditEvent({
      eventType: 'login_success',
      severity: 'info',
      isAnomaly: false,
      userId: user.id,
      username: user.username,
      ipAddress: ip,
      userAgent: ua,
      path,
      detail: `Signed in successfully (${user.role})`,
    });

    const res = NextResponse.json({
      authenticated: true,
      user,
      message: 'Signed in successfully.',
    });
    setSessionCookie(res, rawToken, expiresAt);
    return res;
  } catch (err) {
    console.error('[api/auth/login] Error:', err);
    return NextResponse.json(
      { authenticated: false, message: 'Unable to process sign-in. Please check database connection.' },
      { status: 500 }
    );
  }
}
