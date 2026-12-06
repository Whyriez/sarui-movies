import React from 'react';
import type { Metadata } from 'next';
import { getServerComponentSession } from '@/lib/auth';
import { AdminDashboardClient } from './AdminDashboardClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Dashboard',
  description: 'User management, traffic monitoring, watch logs, and anomaly detection for SaruiMov.',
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
    dbError = 'Database connection is not ready. Please check DATABASE_URL in your environment.';
  }

  return <AdminDashboardClient initialUser={initialUser} initialDbError={dbError} />;
}
