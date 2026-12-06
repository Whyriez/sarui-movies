import React from 'react';
import type { Metadata } from 'next';
import { getServerComponentSession } from '@/lib/auth';
import { AdminDashboardClient } from './AdminDashboardClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Dashboard',
  description: 'Manajemen user, traffic monitor, log tontonan, dan deteksi anomali SaruiMov.',
};

export default async function AdminPage() {
  let initialUser = null;
  let dbError: string | null = null;

  try {
    const session = await getServerComponentSession();
    if (session.authenticated) {
      initialUser = session.user;
    }
  } catch (err) {
    console.error('[admin/page] Failed to verify initial session:', err);
    dbError = 'Koneksi database belum siap. Pastikan DATABASE_URL pada environment sudah benar.';
  }

  return <AdminDashboardClient initialUser={initialUser} initialDbError={dbError} />;
}
