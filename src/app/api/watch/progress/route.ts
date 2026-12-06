import { NextRequest, NextResponse } from 'next/server';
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
        detail: `Called /api/watch/progress without a valid session (${session.reason})`,
      });
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const watchLogId = Number(body?.watchLogId);
    const progressSeconds = Number(body?.progressSeconds);
    const durationSeconds =
      body?.durationSeconds != null && Number.isFinite(Number(body.durationSeconds))
        ? Math.max(1, Math.floor(Number(body.durationSeconds)))
        : null;

    if (!Number.isFinite(watchLogId) || watchLogId <= 0) {
      return NextResponse.json({ ok: false, error: 'Invalid watchLogId' }, { status: 400 });
    }

    const safeProgress = Number.isFinite(progressSeconds)
      ? Math.max(0, Math.floor(progressSeconds))
      : 0;

    const pool = await ensureDbInitialized();
    await pool.query(
      `UPDATE watch_logs
       SET progress_seconds = GREATEST(progress_seconds, ?),
           duration_seconds = COALESCE(?, duration_seconds),
           updated_at = UTC_TIMESTAMP()
       WHERE id = ? AND user_id = ?`,
      [safeProgress, durationSeconds, Math.floor(watchLogId), session.user.id]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/watch/progress] Error:', err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
