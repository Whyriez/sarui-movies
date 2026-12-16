'use client';

import { AppErrorRecovery } from '@/components/ui/AppErrorRecovery';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppErrorRecovery error={error} reset={reset} />;
}
