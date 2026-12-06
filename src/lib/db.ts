import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import { hashPassword, normalizeUsername, verifyPassword } from './password';

declare global {
  // eslint-disable-next-line no-var
  var __saruiMysqlPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __saruiDbInitPromise: Promise<void> | undefined;
}

/**
 * Format a JavaScript Date as UTC 'YYYY-MM-DD HH:mm:ss' for MySQL DATETIME columns.
 */
export function formatDateForMysql(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Convert a MySQL DATETIME string or Date object into a UTC ISO-8601 string.
 */
export function toIsoUtc(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const str = String(val).trim();
  if (!str) return null;
  const isoCandidate = str.includes('T') ? str : str.replace(' ', 'T') + (str.endsWith('Z') ? '' : 'Z');
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseDatabaseUrl(rawUrl: string): mysql.PoolOptions {
  const parsed = new URL(rawUrl);
  const database = parsed.pathname.replace(/^\//, '');
  return {
    host: parsed.hostname,
    port: parsed.port ? parseInt(parsed.port, 10) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
    connectionLimit: 5,
    waitForConnections: true,
    queueLimit: 20,
    connectTimeout: 10000,
    enableKeepAlive: true,
    timezone: 'Z',
    charset: 'utf8mb4',
  };
}

/**
 * Get the singleton MySQL connection pool.
 */
export function getDbPool(): Pool {
  if (globalThis.__saruiMysqlPool) {
    return globalThis.__saruiMysqlPool;
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  const pool = mysql.createPool(parseDatabaseUrl(dbUrl));
  globalThis.__saruiMysqlPool = pool;
  return pool;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    display_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'user') NOT NULL DEFAULT 'user',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    expires_at DATETIME NULL,
    max_devices INT UNSIGNED NOT NULL DEFAULT 2,
    note VARCHAR(255) NULL,
    created_by INT UNSIGNED NULL,
    last_login_at DATETIME NULL,
    last_login_ip VARCHAR(64) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_role (role),
    INDEX idx_users_active_exp (is_active, expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS user_sessions (
    id CHAR(64) PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    ip_address VARCHAR(64) NOT NULL,
    user_agent VARCHAR(512) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NULL,
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_sessions_user_active (user_id, revoked_at, expires_at),
    INDEX idx_sessions_ip (ip_address)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS watch_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    username VARCHAR(64) NOT NULL,
    tmdb_id VARCHAR(32) NOT NULL,
    media_type ENUM('movie', 'tv') NOT NULL,
    title VARCHAR(255) NOT NULL,
    season VARCHAR(16) NULL,
    episode INT UNSIGNED NULL,
    server_id VARCHAR(32) NOT NULL,
    progress_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    duration_seconds INT UNSIGNED NULL,
    ip_address VARCHAR(64) NOT NULL,
    user_agent VARCHAR(512) NULL,
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_watch_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_watch_started (started_at),
    INDEX idx_watch_user_started (user_id, started_at),
    INDEX idx_watch_media (tmdb_id, media_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    event_type VARCHAR(48) NOT NULL,
    severity ENUM('info', 'warn', 'critical') NOT NULL DEFAULT 'info',
    is_anomaly TINYINT(1) NOT NULL DEFAULT 0,
    user_id INT UNSIGNED NULL,
    username VARCHAR(64) NULL,
    ip_address VARCHAR(64) NOT NULL,
    user_agent VARCHAR(512) NULL,
    path VARCHAR(255) NULL,
    detail TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_created (created_at),
    INDEX idx_audit_anomaly (is_anomaly, created_at),
    INDEX idx_audit_event (event_type, created_at),
    INDEX idx_audit_ip (ip_address, created_at),
    INDEX idx_audit_user (user_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS user_watch_history (
    user_id INT UNSIGNED NOT NULL,
    item_id VARCHAR(64) NOT NULL,
    tmdb_id VARCHAR(32) NOT NULL,
    media_type ENUM('movie', 'tv', 'anime') NOT NULL DEFAULT 'movie',
    title VARCHAR(255) NOT NULL,
    poster_path VARCHAR(255) NULL,
    backdrop_path VARCHAR(255) NULL,
    season VARCHAR(16) NULL,
    episode INT UNSIGNED NULL,
    episode_title VARCHAR(255) NULL,
    progress_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    duration_seconds INT UNSIGNED NULL,
    last_watched_at BIGINT UNSIGNED NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, item_id),
    CONSTRAINT fk_user_history_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_history_recent (user_id, last_watched_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

async function syncEnvAdmin(pool: Pool): Promise<void> {
  const rawAdminUser = process.env.ADMIN_USERNAME || 'admin';
  const adminUsername = normalizeUsername(rawAdminUser) || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD || process.env.STREAM_LICENSE_KEY;

  if (!adminPassword) {
    return;
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, username, password_hash, role, is_active, expires_at FROM users WHERE username = ? LIMIT 1',
    [adminUsername]
  );

  if (rows.length === 0) {
    const pwHash = hashPassword(adminPassword);
    await pool.query(
      `INSERT INTO users (username, display_name, password_hash, role, is_active, expires_at, max_devices, note)
       VALUES (?, ?, ?, 'admin', 1, NULL, 10, 'Env-initialized admin')`,
      [adminUsername, 'Administrator', pwHash]
    );
    return;
  }

  const existing = rows[0];
  if (existing.role === 'admin') {
    const passwordMatches = verifyPassword(adminPassword, String(existing.password_hash || ''));
    const needsActivation = Number(existing.is_active) !== 1 || existing.expires_at !== null;
    if (!passwordMatches || needsActivation) {
      const nextHash = passwordMatches ? existing.password_hash : hashPassword(adminPassword);
      await pool.query(
        'UPDATE users SET password_hash = ?, is_active = 1, expires_at = NULL WHERE id = ?',
        [nextHash, existing.id]
      );
    }
  }
}

/**
 * Ensure all MySQL tables exist and the env-configured admin user is seeded.
 * Singleton promise resets on failure so transient errors can recover.
 */
export async function ensureDbInitialized(): Promise<Pool> {
  const pool = getDbPool();

  if (!globalThis.__saruiDbInitPromise) {
    globalThis.__saruiDbInitPromise = (async () => {
      for (const sql of SCHEMA_STATEMENTS) {
        await pool.query(sql);
      }
      await syncEnvAdmin(pool);
    })().catch((err) => {
      globalThis.__saruiDbInitPromise = undefined;
      throw err;
    });
  }

  await globalThis.__saruiDbInitPromise;
  return pool;
}
