import crypto from 'crypto';

const SCRYPT_KEYLEN = 64;

/**
 * Normalize and validate username: lowercase, trimmed, [a-z0-9._-]{3,64}.
 * Returns empty string if invalid.
 */
export function normalizeUsername(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,64}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/**
 * Hash a plaintext password using scrypt with a 16-byte random salt.
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verify a plaintext password against a stored scrypt$<salt>$<hash> string.
 */
export function verifyPassword(plain: string, stored: string): boolean {
  if (!plain || !stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, storedHex] = parts;
  if (!salt || !storedHex) return false;

  try {
    const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (derived.length !== storedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

/**
 * Generate a cryptographically random raw session token.
 */
export function generateRawSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Hash a raw session token with SHA-256 (keyed with AUTH_SESSION_SECRET if set)
 * so raw session tokens are never stored in MySQL.
 */
export function hashSessionToken(rawToken: string): string {
  const secret = process.env.AUTH_SESSION_SECRET || '';
  if (secret) {
    return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
  }
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Compute an expiration Date from a preset or custom ISO date string.
 * Returns null for 'permanent'.
 */
export function computeExpiryDate(
  preset: string,
  customIso?: string | null,
  fromDate: Date = new Date()
): Date | null {
  const baseMs = fromDate.getTime();
  switch (preset) {
    case '1h':
      return new Date(baseMs + 1 * 60 * 60 * 1000);
    case '24h':
      return new Date(baseMs + 24 * 60 * 60 * 1000);
    case '7d':
      return new Date(baseMs + 7 * 24 * 60 * 60 * 1000);
    case '30d':
      return new Date(baseMs + 30 * 24 * 60 * 60 * 1000);
    case '90d':
      return new Date(baseMs + 90 * 24 * 60 * 60 * 1000);
    case '180d':
      return new Date(baseMs + 180 * 24 * 60 * 60 * 1000);
    case '365d':
      return new Date(baseMs + 365 * 24 * 60 * 60 * 1000);
    case 'permanent':
      return null;
    case 'custom': {
      if (!customIso) return null;
      const parsed = new Date(customIso);
      if (Number.isNaN(parsed.getTime())) return null;
      return parsed;
    }
    default:
      return new Date(baseMs + 30 * 24 * 60 * 60 * 1000);
  }
}
