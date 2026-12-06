import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  getAuthenticatedSession,
  revokeSessionByToken,
} from '@/lib/auth';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;

  const session = await getAuthenticatedSession(req).catch(() => ({
    authenticated: false as const,
    reason: 'invalid' as const,
  }));

  await revokeSessionByToken(rawToken);

  if (session.authenticated) {
    await logAuditEvent({
      eventType: 'logout',
      severity: 'info',
      isAnomaly: false,
      userId: session.user.id,
      username: session.user.username,
      ipAddress: ip,
      userAgent: ua,
      path: req.nextUrl.pathname,
      detail: 'User keluar dari sesi',
    });
  }

  const res = NextResponse.json({ authenticated: false, message: 'Logged out.' });
  clearSessionCookie(res);
  return res;
}
