import type { Metadata } from 'next';
import HistoryClient from './HistoryClient';

export const metadata: Metadata = {
  title: 'Watch History | SaruiMovies',
  description: 'View and manage your recently watched movies, TV series, and anime.',
};

export default function HistoryPage() {
  return <HistoryClient />;
}

