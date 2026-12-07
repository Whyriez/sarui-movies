const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  const code = ts.transpileModule(fs.readFileSync(fullPath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  const requireLocal = (name) => {
    if (mocks[name]) return mocks[name];
    return require(name);
  };

  new Function('require', 'module', 'exports', '__dirname', '__filename', code)(
    requireLocal,
    module,
    module.exports,
    path.dirname(fullPath),
    fullPath
  );
  return module.exports;
}

test('hashPassword and verifyPassword round-trip and reject wrong passwords', () => {
  const pw = loadTsModule('src/lib/password.ts');

  const hash1 = pw.hashPassword('SecretPass123!');
  const hash2 = pw.hashPassword('SecretPass123!');

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2, 'random salts should produce different hashes');
  assert.equal(pw.verifyPassword('SecretPass123!', hash1), true);
  assert.equal(pw.verifyPassword('WrongPass123!', hash1), false);
  assert.equal(pw.verifyPassword('', hash1), false);
  assert.equal(pw.verifyPassword('SecretPass123!', 'invalid-format'), false);
});

test('hashSessionToken is deterministic and sensitive to token input', () => {
  const pw = loadTsModule('src/lib/password.ts');

  const rawA = pw.generateRawSessionToken();
  const rawB = pw.generateRawSessionToken();
  assert.equal(rawA.length, 64);
  assert.notEqual(rawA, rawB);

  assert.equal(pw.hashSessionToken(rawA), pw.hashSessionToken(rawA));
  assert.notEqual(pw.hashSessionToken(rawA), pw.hashSessionToken(rawB));
});

test('computeExpiryDate handles presets, permanent, and custom ISO strings', () => {
  const pw = loadTsModule('src/lib/password.ts');
  const now = new Date('2026-01-01T00:00:00.000Z');

  assert.equal(pw.computeExpiryDate('permanent', null, now), null);
  assert.equal(
    pw.computeExpiryDate('1h', null, now).toISOString(),
    '2026-01-01T01:00:00.000Z'
  );
  assert.equal(
    pw.computeExpiryDate('24h', null, now).toISOString(),
    '2026-01-02T00:00:00.000Z'
  );
  assert.equal(
    pw.computeExpiryDate('7d', null, now).toISOString(),
    '2026-01-08T00:00:00.000Z'
  );
  assert.equal(
    pw.computeExpiryDate('30d', null, now).toISOString(),
    '2026-01-31T00:00:00.000Z'
  );
  assert.equal(
    pw.computeExpiryDate('custom', '2026-06-15T12:30:00.000Z', now).toISOString(),
    '2026-06-15T12:30:00.000Z'
  );
  assert.equal(pw.computeExpiryDate('custom', 'not-a-date', now), null);
});

test('normalizeUsername normalizes valid usernames and rejects invalid ones', () => {
  const pw = loadTsModule('src/lib/password.ts');

  assert.equal(pw.normalizeUsername('  Budi.Santoso_01 '), 'budi.santoso_01');
  assert.equal(pw.normalizeUsername('ab'), '');
  assert.equal(pw.normalizeUsername('user name!'), '');
  assert.equal(pw.normalizeUsername('admin'), 'admin');
});

test('buildAuthorizedEmbedUrl constructs server1 URL with ephemeral token on server', () => {
  const embedTokenMod = loadTsModule('src/lib/embedToken.ts');
  const streamServersMeta = loadTsModule('src/lib/streamServers.ts');
  const serverBuilder = loadTsModule('src/lib/streamServers.server.ts', {
    './embedToken': embedTokenMod,
    './streamServers': streamServersMeta,
  });

  const { server, embedUrl } = serverBuilder.buildAuthorizedEmbedUrl('server1', {
    isSeries: true,
    tmdbId: '66732',
    season: '2',
    episode: 4,
    title: 'Stranger Things',
    startTime: 120,
  });

  assert.equal(server.id, 'server1');
  assert.ok(embedUrl.includes('/embed/tv/66732/2/4?'));
  assert.ok(embedUrl.includes('token='));
  assert.ok(embedUrl.includes('t=120'));
  assert.ok(embedUrl.includes('autoplay=1'));
});

test('/api/auth/change-password validates, verifies current password, updates hash, revokes other sessions, and logs audit events', async () => {
  const pw = loadTsModule('src/lib/password.ts');
  const currentHash = pw.hashPassword('OldPass123!');
  let updatedHash = currentHash;
  const queries = [];
  const auditCalls = [];

  let mockSession = {
    authenticated: true,
    sessionId: 'sess_current',
    user: {
      id: 42,
      username: 'budi',
      displayName: 'Budi',
      role: 'user',
      isActive: true,
      expiresAt: null,
      maxDevices: 2,
    },
  };

  const route = loadTsModule('src/app/api/auth/change-password/route.ts', {
    'next/server': {
      NextRequest: class {},
      NextResponse: {
        json: (body, init = {}) => ({
          status: init.status || 200,
          body,
          json: async () => body,
        }),
      },
    },
    '@/lib/password': pw,
    '@/lib/auth': {
      getAuthenticatedSession: async () => mockSession,
    },
    '@/lib/audit': {
      getClientIp: () => '127.0.0.1',
      getUserAgent: () => 'node-test',
      logAuditEvent: async (entry) => {
        auditCalls.push(entry);
      },
    },
    '@/lib/db': {
      ensureDbInitialized: async () => ({
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('SELECT password_hash FROM users')) {
            return [[{ password_hash: updatedHash }]];
          }
          if (sql.includes('UPDATE users SET password_hash')) {
            updatedHash = params[0];
          }
          return [{ affectedRows: 1 }];
        },
      }),
    },
  });

  const makeReq = (body) => ({
    json: async () => body,
    headers: new Headers(),
    nextUrl: { pathname: '/api/auth/change-password' },
  });

  // 1. Unauthenticated -> 401 + anomaly
  mockSession = { authenticated: false, reason: 'missing' };
  const res401 = await route.POST(makeReq({ currentPassword: 'x', newPassword: 'y' }));
  assert.equal(res401.status, 401);
  assert.equal(auditCalls[0].eventType, 'anomaly_unauthorized_api');

  // Restore authenticated user
  mockSession = {
    authenticated: true,
    sessionId: 'sess_current',
    user: {
      id: 42,
      username: 'budi',
      displayName: 'Budi',
      role: 'user',
      isActive: true,
      expiresAt: null,
      maxDevices: 2,
    },
  };

  // 2. Wrong current password -> 400 + password_change_failed
  const resWrong = await route.POST(
    makeReq({
      currentPassword: 'WrongPassword!',
      newPassword: 'NewPass456!',
      confirmPassword: 'NewPass456!',
    })
  );
  assert.equal(resWrong.status, 400);
  assert.equal(auditCalls[1].eventType, 'password_change_failed');
  assert.equal(auditCalls[1].isAnomaly, true);

  // 3. Valid password change + revokeOtherSessions -> 200
  const resOk = await route.POST(
    makeReq({
      currentPassword: 'OldPass123!',
      newPassword: 'NewPass456!',
      confirmPassword: 'NewPass456!',
      revokeOtherSessions: true,
    })
  );
  assert.equal(resOk.status, 200);
  assert.equal(pw.verifyPassword('NewPass456!', updatedHash), true);
  assert.equal(pw.verifyPassword('OldPass123!', updatedHash), false);
  assert.ok(queries.some((q) => q.sql.includes('UPDATE user_sessions') && q.params[1] === 'sess_current'));
  assert.equal(auditCalls[2].eventType, 'password_changed');
  assert.equal(auditCalls[2].isAnomaly, false);
});
