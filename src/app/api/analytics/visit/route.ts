import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const VISIT_DEDUP_MS = 30_000;
const recentVisitMap = new Map<string, number>();

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const ua = getUserAgent(req);
    const body = await req.json().catch(() => ({}));
    const visitedPath = typeof body?.path === 'string'
      ? body.path.trim().slice(0, 200) || '/'
      : '/';

    const key = `${ip}:${visitedPath}`;
    const now = Date.now();
    const last = recentVisitMap.get(key) || 0;
    if (now - last < VISIT_DEDUP_MS) {
      return NextResponse.json({ ok: true, deduplicated: true });
    }

    if (recentVisitMap.size > 2000) {
      recentVisitMap.clear();
    }
    recentVisitMap.set(key, now);

    const session = await getAuthenticatedSession(req).catch(() => ({
      authenticated: false as const,
      reason: 'missing' as const,
    }));

    await logAuditEvent({
      eventType: 'page_visit',
      severity: 'info',
      isAnomaly: false,
      userId: session.authenticated ? session.user.id : null,
      username: session.authenticated ? session.user.username : null,
      ipAddress: ip,
      userAgent: ua,
      path: visitedPath,
      detail: `Page view: ${visitedPath}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/analytics/visit] Error:', err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
