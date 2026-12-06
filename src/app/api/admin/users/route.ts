import { NextRequest, NextResponse } from 'next/server';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, formatDateForMysql, toIsoUtc } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { computeExpiryDate, hashPassword, normalizeUsername } from '@/lib/password';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function computeUserStatus(isActive: boolean, expiresAtIso: string | null): 'active' | 'expired' | 'disabled' {
  if (!isActive) return 'disabled';
  if (expiresAtIso && new Date(expiresAtIso).getTime() <= Date.now()) return 'expired';
  return 'active';
}

export async function GET(req: NextRequest) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  try {
    const pool = await ensureDbInitialized();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const statusFilter = (searchParams.get('status') || 'all').toLowerCase();

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         u.id,
         u.username,
         u.display_name,
         u.role,
         u.is_active,
         u.expires_at,
         u.max_devices,
         u.note,
         u.last_login_at,
         u.last_login_ip,
         u.created_at,
         (SELECT COUNT(*) FROM user_sessions s
          WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP()) AS activeSessions,
         (SELECT COUNT(*) FROM watch_logs w WHERE w.user_id = u.id) AS totalWatches,
         (SELECT w2.title FROM watch_logs w2 WHERE w2.user_id = u.id ORDER BY w2.started_at DESC LIMIT 1) AS lastWatchTitle,
         (SELECT w3.started_at FROM watch_logs w3 WHERE w3.user_id = u.id ORDER BY w3.started_at DESC LIMIT 1) AS lastWatchAt
       FROM users u
       ORDER BY u.role ASC, u.created_at DESC`
    );

    const mapped = rows
      .map((r) => {
        const isActive = Number(r.is_active) === 1;
        const expiresAt = toIsoUtc(r.expires_at);
        const status = computeUserStatus(isActive, expiresAt);
        return {
          id: Number(r.id),
          username: String(r.username),
          displayName: String(r.display_name),
          role: r.role === 'admin' ? 'admin' : 'user',
          isActive,
          status,
          expiresAt,
          maxDevices: Number(r.max_devices || 2),
          note: r.note ? String(r.note) : null,
          lastLoginAt: toIsoUtc(r.last_login_at),
          lastLoginIp: r.last_login_ip ? String(r.last_login_ip) : null,
          createdAt: toIsoUtc(r.created_at),
          activeSessions: Number(r.activeSessions || 0),
          totalWatches: Number(r.totalWatches || 0),
          lastWatchTitle: r.lastWatchTitle ? String(r.lastWatchTitle) : null,
          lastWatchAt: toIsoUtc(r.lastWatchAt),
        };
      })
      .filter((u) => {
        if (statusFilter !== 'all' && u.status !== statusFilter) return false;
        if (search) {
          const hay = `${u.username} ${u.displayName} ${u.note || ''} ${u.lastLoginIp || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

    return NextResponse.json({ users: mapped });
  } catch (err) {
    console.error('[api/admin/users GET] Error:', err);
    return NextResponse.json({ error: 'Failed to load users.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  const ip = getClientIp(req);
  const ua = getUserAgent(req);

  try {
    const body = await req.json().catch(() => ({}));
    const rawUsername = typeof body?.username === 'string' ? body.username : '';
    const username = normalizeUsername(rawUsername);
    const displayName = typeof body?.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 120)
      : username;
    const password = typeof body?.password === 'string' ? body.password : '';
    const role = body?.role === 'admin' ? 'admin' : 'user';
    const durationPreset = typeof body?.durationPreset === 'string' ? body.durationPreset : '30d';
    const customExpiresAt = typeof body?.expiresAt === 'string' ? body.expiresAt : null;
    const maxDevices = Math.min(20, Math.max(1, Number(body?.maxDevices) || 2));
    const note = typeof body?.note === 'string' && body.note.trim()
      ? body.note.trim().slice(0, 255)
      : null;

    if (!username) {
      return NextResponse.json(
        { error: 'Username must be 3-64 characters (lowercase letters, numbers, dots, underscores, or hyphens).' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    let expiresDate: Date | null = null;
    if (durationPreset !== 'permanent') {
      expiresDate = computeExpiryDate(durationPreset, customExpiresAt);
      if (!expiresDate) {
        return NextResponse.json(
          { error: 'Invalid expiration date.' },
          { status: 400 }
        );
      }
    }

    const pool = await ensureDbInitialized();
    const [existing] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username]
    );

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `Username "${username}" is already registered.` },
        { status: 409 }
      );
    }

    const pwHash = hashPassword(password);
    const expiresMysql = expiresDate ? formatDateForMysql(expiresDate) : null;

    const [insertRes] = await pool.query<ResultSetHeader>(
      `INSERT INTO users (username, display_name, password_hash, role, is_active, expires_at, max_devices, note, created_by)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [username, displayName, pwHash, role, expiresMysql, maxDevices, note, adminCheck.user.id]
    );

    await logAuditEvent({
      eventType: 'admin_user_created',
      severity: 'info',
      isAnomaly: false,
      userId: adminCheck.user.id,
      username: adminCheck.user.username,
      ipAddress: ip,
      userAgent: ua,
      path: req.nextUrl.pathname,
      detail: `Admin created user "${username}" (role=${role}, expires=${expiresDate ? expiresDate.toISOString() : 'permanent'}, maxDevices=${maxDevices})`,
    });

    return NextResponse.json(
      {
        user: {
          id: Number(insertRes.insertId),
          username,
          displayName,
          role,
          isActive: true,
          status: 'active',
          expiresAt: expiresDate ? expiresDate.toISOString() : null,
          maxDevices,
          note,
        },
        message: `Account ${username} created successfully.`,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/admin/users POST] Error:', err);
    return NextResponse.json({ error: 'Failed to create user account.' }, { status: 500 });
  }
}
