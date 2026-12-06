import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedSession } from '@/lib/auth';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

// Helper: Convert SRT string ke VTT string
function convertSrtToVtt(srtContent: string): string {
  let vtt = srtContent.replace(/(\d{2}):(\d{2}):(\d{2}),(\d{3})/g, '$1:$2:$3.$4');
  if (!vtt.startsWith('WEBVTT')) {
    vtt = 'WEBVTT\n\n' + vtt;
  }
  return vtt;
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ua = getUserAgent(req);

  try {
    const session = await getAuthenticatedSession(req);
    if (!session.authenticated) {
      await logAuditEvent({
        eventType: 'anomaly_unauthorized_api',
        severity: 'warn',
        isAnomaly: true,
        ipAddress: ip,
        userAgent: ua,
        path: req.nextUrl.pathname,
        detail: `Attempted subtitle upload without signing in (${session.reason})`,
      });
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const formData = await req.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    const fileName = file.name;
    const fileExt = fileName.split('.').pop()?.toLowerCase();

    let fileBody: BodyInit | string = file;
    const contentType = 'text/vtt';
    const finalFileName = `${Date.now()}-${fileName.replace(/\.srt$/i, '.vtt')}`;

    if (fileExt === 'srt') {
      const text = await file.text();
      fileBody = convertSrtToVtt(text);
    } else if (fileExt === 'vtt') {
      fileBody = file;
    } else {
      return NextResponse.json({ error: 'Only .srt and .vtt files are allowed' }, { status: 400 });
    }

    const { data, error } = await supabase.storage
      .from('temp-subtitles')
      .upload(finalFileName, fileBody, {
        contentType,
        upsert: false,
      });

    if (error) {
      console.error('Supabase Upload Error:', error);
      throw error;
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from('temp-subtitles').getPublicUrl(data.path);

    return NextResponse.json({ url: publicUrl });
  } catch (error) {
    console.error('Upload handler error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
