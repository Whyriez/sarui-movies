'use client';

import './globals.css';
import { AppErrorRecovery } from '@/components/ui/AppErrorRecovery';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="id" className="dark notranslate" translate="no">
      <body className="bg-[#09090b] text-zinc-100 antialiased">
        <AppErrorRecovery error={error} reset={reset} />
      </body>
    </html>
  );
}
