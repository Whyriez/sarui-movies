import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, toIsoUtc } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  try {
    const pool = await ensureDbInitialized();
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30', 10) || 30));
    const offset = (page - 1) * limit;

    const anomaliesOnly = searchParams.get('anomaliesOnly') === '1';
    const severity = searchParams.get('severity') || 'all';
    const eventType = (searchParams.get('eventType') || 'all').trim();
    const username = (searchParams.get('username') || 'all').trim();
    const search = (searchParams.get('search') || '').trim();
    const days = searchParams.get('days') || '7';

    const where: string[] = [];
    const params: unknown[] = [];

    if (anomaliesOnly) {
      where.push('is_anomaly = 1');
    }

    if (username === '__guest__') {
      where.push('username IS NULL');
    } else if (username && username !== 'all') {
      where.push('username = ?');
      params.push(username);
    }

    if (severity === 'info' || severity === 'warn' || severity === 'critical') {
      where.push('severity = ?');
      params.push(severity);
    }

    if (eventType && eventType !== 'all') {
      where.push('event_type = ?');
      params.push(eventType);
    }

    if (search) {
      where.push('(username LIKE ? OR ip_address LIKE ? OR path LIKE ? OR detail LIKE ? OR event_type LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    if (days !== 'all') {
      const daysNum = Math.min(365, Math.max(1, parseInt(days, 10) || 7));
      where.push('created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)');
      params.push(daysNum);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM audit_logs ${whereSql}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, event_type, severity, is_anomaly, user_id, username, ip_address, user_agent, path, detail, created_at
       FROM audit_logs
       ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    return NextResponse.json({
      logs: rows.map((r) => ({
        id: Number(r.id),
        eventType: String(r.event_type),
        severity: String(r.severity),
        isAnomaly: Boolean(r.is_anomaly),
        userId: r.user_id ? Number(r.user_id) : null,
        username: r.username ? String(r.username) : null,
        ipAddress: String(r.ip_address),
        userAgent: r.user_agent ? String(r.user_agent) : null,
        path: r.path ? String(r.path) : null,
        detail: r.detail ? String(r.detail) : null,
        createdAt: toIsoUtc(r.created_at),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    console.error('[api/admin/audit-logs] Error:', err);
    return NextResponse.json({ error: 'Failed to load audit logs.' }, { status: 500 });
  }
}
