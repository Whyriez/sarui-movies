import { NextRequest, NextResponse } from 'next/server';
import { generateEmbedToken } from '@/lib/embedToken';
import { getAuthenticatedSession } from '@/lib/auth';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);
  const session = await getAuthenticatedSession(req);

  if (!session.authenticated) {
    await logAuditEvent({
      eventType: 'anomaly_unauthorized_api',
      severity: 'warn',
      isAnomaly: true,
      ipAddress: ip,
      userAgent: ua,
      path: req.nextUrl.pathname,
      detail: `Attempted to generate embed-token without signing in (${session.reason})`,
    });
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const mediaId = searchParams.get('mediaId');

  if (!mediaId) {
    return NextResponse.json({ error: 'mediaId is required' }, { status: 400 });
  }

  const token = generateEmbedToken(mediaId, 180);
  return NextResponse.json({ token });
}
