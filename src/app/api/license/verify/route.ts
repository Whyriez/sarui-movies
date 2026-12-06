import { NextRequest, NextResponse } from 'next/server';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const ua = getUserAgent(request);
  let attemptedKey = '';
  try {
    const body = await request.json().catch(() => ({}));
    if (typeof body?.key === 'string') {
      attemptedKey = body.key.trim().slice(0, 64);
    }
  } catch {}

  await logAuditEvent({
    eventType: 'anomaly_unauthorized_api',
    severity: 'warn',
    isAnomaly: true,
    ipAddress: ip,
    userAgent: ua,
    path: '/api/license/verify',
    detail: `Legacy static license endpoint called${attemptedKey ? ` (key=${attemptedKey})` : ''}`,
  });

  return NextResponse.json(
    {
      valid: false,
      message: 'Static license keys are disabled. Please sign in with your authorized account.',
    },
    { status: 410 }
  );
}
