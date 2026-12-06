import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, getAuthenticatedSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedSession(req);
    if (session.authenticated) {
      return NextResponse.json({
        authenticated: true,
        user: session.user,
      });
    }

    const res = NextResponse.json({
      authenticated: false,
      user: null,
      reason: session.reason,
    });
    if (session.reason !== 'missing') {
      clearSessionCookie(res);
    }
    return res;
  } catch (err) {
    console.error('[api/auth/me] Error:', err);
    return NextResponse.json(
      { authenticated: false, user: null, reason: 'error' },
      { status: 500 }
    );
  }
}
