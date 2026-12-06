import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDbInitialized, formatDateForMysql, toIsoUtc } from '@/lib/db';
import { requireAdminSession } from '@/lib/auth';
import { computeExpiryDate, hashPassword, normalizeUsername } from '@/lib/password';
import { getClientIp, getUserAgent, logAuditEvent } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  const targetId = Number(params.id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    return NextResponse.json({ error: 'Invalid user ID.' }, { status: 400 });
  }

  const ip = getClientIp(req);
  const ua = getUserAgent(req);

  try {
    const pool = await ensureDbInitialized();
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, username, display_name, role, is_active, expires_at, max_devices, note FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: 'User tidak ditemukan.' }, { status: 404 });
    }

    const target = rows[0];
    const body = await req.json().catch(() => ({}));

    if (body?.revokeSessions === true) {
      await pool.query(
        'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, UTC_TIMESTAMP()) WHERE user_id = ? AND revoked_at IS NULL',
        [targetId]
      );
      await logAuditEvent({
        eventType: 'admin_sessions_revoked',
        severity: 'info',
        isAnomaly: false,
        userId: adminCheck.user.id,
        username: adminCheck.user.username,
        ipAddress: ip,
        userAgent: ua,
        path: req.nextUrl.pathname,
        detail: `Admin mencabut semua sesi aktif untuk user "${target.username}"`,
      });
      return NextResponse.json({ message: `Semua sesi aktif ${target.username} telah dicabut.` });
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    const changes: string[] = [];

    if (typeof body?.displayName === 'string' && body.displayName.trim()) {
      updates.push('display_name = ?');
      values.push(body.displayName.trim().slice(0, 120));
      changes.push('displayName');
    }

    if (typeof body?.isActive === 'boolean') {
      if (targetId === adminCheck.user.id && body.isActive === false) {
        return NextResponse.json(
          { error: 'Anda tidak dapat menonaktifkan akun admin Anda sendiri.' },
          { status: 400 }
        );
      }
      updates.push('is_active = ?');
      values.push(body.isActive ? 1 : 0);
      changes.push(`isActive=${body.isActive}`);
      if (!body.isActive) {
        await pool.query(
          'UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, UTC_TIMESTAMP()) WHERE user_id = ? AND revoked_at IS NULL',
          [targetId]
        );
      }
    }

    if (body?.maxDevices !== undefined) {
      const md = Math.min(20, Math.max(1, Number(body.maxDevices) || 2));
      updates.push('max_devices = ?');
      values.push(md);
      changes.push(`maxDevices=${md}`);
    }

    if (body?.note !== undefined) {
      const noteVal = typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 255)
        : null;
      updates.push('note = ?');
      values.push(noteVal);
      changes.push('note');
    }

    if (typeof body?.password === 'string' && body.password.length > 0) {
      if (body.password.length < 6) {
        return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
      }
      updates.push('password_hash = ?');
      values.push(hashPassword(body.password));
      changes.push('password');
    }

    if (typeof body?.extendDays === 'number' && Number.isFinite(body.extendDays) && body.extendDays > 0) {
      const existingIso = toIsoUtc(target.expires_at);
      const baseMs = existingIso && new Date(existingIso).getTime() > Date.now()
        ? new Date(existingIso).getTime()
        : Date.now();
      const nextExp = new Date(baseMs + body.extendDays * 24 * 60 * 60 * 1000);
      updates.push('expires_at = ?');
      values.push(formatDateForMysql(nextExp));
      changes.push(`extendDays=+${body.extendDays}d`);
    } else if (typeof body?.durationPreset === 'string') {
      if (body.durationPreset === 'permanent') {
        updates.push('expires_at = NULL');
        changes.push('expiresAt=permanent');
      } else {
        const nextExp = computeExpiryDate(body.durationPreset, body.expiresAt ?? null);
        if (!nextExp) {
          return NextResponse.json({ error: 'Tanggal expired tidak valid.' }, { status: 400 });
        }
        updates.push('expires_at = ?');
        values.push(formatDateForMysql(nextExp));
        changes.push(`expiresAt=${nextExp.toISOString()}`);
      }
    } else if (body?.expiresAt !== undefined) {
      if (body.expiresAt === null || body.expiresAt === '') {
        updates.push('expires_at = NULL');
        changes.push('expiresAt=permanent');
      } else {
        const parsed = new Date(String(body.expiresAt));
        if (Number.isNaN(parsed.getTime())) {
          return NextResponse.json({ error: 'Format expiresAt tidak valid.' }, { status: 400 });
        }
        updates.push('expires_at = ?');
        values.push(formatDateForMysql(parsed));
        changes.push(`expiresAt=${parsed.toISOString()}`);
      }
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: 'Tidak ada perubahan yang dikirim.' }, { status: 400 });
    }

    values.push(targetId);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);

    await logAuditEvent({
      eventType: 'admin_user_updated',
      severity: 'info',
      isAnomaly: false,
      userId: adminCheck.user.id,
      username: adminCheck.user.username,
      ipAddress: ip,
      userAgent: ua,
      path: req.nextUrl.pathname,
      detail: `Admin mengubah user "${target.username}": ${changes.join(', ')}`,
    });

    return NextResponse.json({ message: `Data user ${target.username} berhasil diperbarui.` });
  } catch (err) {
    console.error('[api/admin/users PATCH] Error:', err);
    return NextResponse.json({ error: 'Gagal memperbarui user.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const adminCheck = await requireAdminSession(req);
  if (!adminCheck.ok) return adminCheck.response;

  const targetId = Number(params.id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    return NextResponse.json({ error: 'Invalid user ID.' }, { status: 400 });
  }

  if (targetId === adminCheck.user.id) {
    return NextResponse.json(
      { error: 'Anda tidak dapat menghapus akun admin yang sedang digunakan.' },
      { status: 400 }
    );
  }

  const ip = getClientIp(req);
  const ua = getUserAgent(req);

  try {
    const pool = await ensureDbInitialized();
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, username, role FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: 'User tidak ditemukan.' }, { status: 404 });
    }

    const targetUsername = String(rows[0].username);
    const envAdminUsername = normalizeUsername(process.env.ADMIN_USERNAME || 'admin') || 'admin';
    if (targetUsername === envAdminUsername) {
      return NextResponse.json(
        { error: 'Akun admin utama dari environment (.env) tidak dapat dihapus.' },
        { status: 400 }
      );
    }

    await pool.query('DELETE FROM users WHERE id = ?', [targetId]);

    await logAuditEvent({
      eventType: 'admin_user_deleted',
      severity: 'warn',
      isAnomaly: false,
      userId: adminCheck.user.id,
      username: adminCheck.user.username,
      ipAddress: ip,
      userAgent: ua,
      path: req.nextUrl.pathname,
      detail: `Admin menghapus user "${targetUsername}" (id=${targetId})`,
    });

    return NextResponse.json({ message: `User ${targetUsername} berhasil dihapus.` });
  } catch (err) {
    console.error('[api/admin/users DELETE] Error:', err);
    return NextResponse.json({ error: 'Gagal menghapus user.' }, { status: 500 });
  }
}
