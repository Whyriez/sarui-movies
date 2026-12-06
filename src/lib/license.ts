/**
 * Pure duration & expiry formatting helpers for UI display.
 * All authentication and access validation is enforced server-side via MySQL sessions.
 */

export function getRemainingSecondsFromIso(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const targetMs = new Date(expiresAt).getTime();
  if (Number.isNaN(targetMs)) return null;
  return Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
}

export function formatDuration(seconds: number): string {
  if (seconds >= 86400) {
    const days = Math.floor(seconds / 86400);
    return `${days}d`;
  }
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
  }
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatRemainingExpiry(expiresAt: string | null | undefined): string {
  if (!expiresAt) return 'Permanen';
  const sec = getRemainingSecondsFromIso(expiresAt);
  if (sec === null) return 'Permanen';
  if (sec <= 0) return 'Kadaluarsa';
  return formatDuration(sec);
}
