import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized } from '@/lib/db';
import { getAuthenticatedSession } from '@/lib/auth';
import { hashPassword, normalizeUsername, verifyPassword } from '@/lib/password';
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
        detail: `Called /api/auth/change-password without a valid session (${session.reason})`,
      });
      return NextResponse.json(
        { ok: false, error: 'Please sign in first to change your password.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : newPassword;
    const revokeOtherSessions = body?.revokeOtherSessions !== false;

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { ok: false, error: 'Current password and new password are required.' },
        { status: 400 }
      );
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return NextResponse.json(
        { ok: false, error: 'New password must be between 6 and 128 characters.' },
        { status: 400 }
      );
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { ok: false, error: 'New password and confirmation do not match.' },
        { status: 400 }
      );
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        { ok: false, error: 'New password must be different from your current password.' },
        { status: 400 }
      );
    }

    const envAdminUsername = normalizeUsername(process.env.ADMIN_USERNAME || 'admin') || 'admin';
    const hasEnvAdminPassword = Boolean(process.env.ADMIN_PASSWORD || process.env.STREAM_LICENSE_KEY);
    if (session.user.username === envAdminUsername && hasEnvAdminPassword) {
      return NextResponse.json(
        {
          ok: false,
          error: 'The primary admin password is managed via environment configuration (ADMIN_PASSWORD).',
        },
        { status: 400 }
      );
    }

    const pool = await ensureDbInitialized();
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
      [session.user.id]
    );

    if (rows.length === 0) {
      return NextResponse.json({ ok: false, error: 'User account not found.' }, { status: 404 });
    }

    const currentValid = verifyPassword(currentPassword, String(rows[0].password_hash || ''));
    if (!currentValid) {
      await logAuditEvent({
        eventType: 'password_change_failed',
        severity: 'warn',
        isAnomaly: true,
        userId: session.user.id,
        username: session.user.username,
        ipAddress: ip,
        userAgent: ua,
        path,
        detail: 'Incorrect current password provided during password change',
      });
      return NextResponse.json(
        { ok: false, error: 'Current password is incorrect.' },
        { status: 400 }
      );
    }

    const nextHash = hashPassword(newPassword);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [
      nextHash,
      session.user.id,
    ]);

    if (revokeOtherSessions) {
      await pool.query(
        `UPDATE user_sessions
         SET revoked_at = COALESCE(revoked_at, UTC_TIMESTAMP())
         WHERE user_id = ? AND id <> ? AND revoked_at IS NULL`,
        [session.user.id, session.sessionId]
      );
    }

    await logAuditEvent({
      eventType: 'password_changed',
      severity: 'info',
      isAnomaly: false,
      userId: session.user.id,
      username: session.user.username,
      ipAddress: ip,
      userAgent: ua,
      path,
      detail: revokeOtherSessions
        ? 'User changed password and revoked other active sessions'
        : 'User changed password',
    });

    return NextResponse.json({
      ok: true,
      message: revokeOtherSessions
        ? 'Password updated successfully. Other active sessions have been signed out.'
        : 'Password updated successfully.',
    });
  } catch (err) {
    console.error('[api/auth/change-password] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to update password. Please try again.' },
      { status: 500 }
    );
  }
}
