const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadVerifyRoute(auditCalls) {
  const code = ts.transpileModule(
    fs.readFileSync(path.resolve(__dirname, '../src/app/api/license/verify/route.ts'), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }
  ).outputText;

  const module = { exports: {} };
  const requireLocal = (name) => {
    if (name === 'next/server') {
      return {
        NextRequest: class {},
        NextResponse: {
          json: (body, init = {}) => ({
            status: init.status || 200,
            body,
            json: async () => body,
          }),
        },
      };
    }
    if (name === '@/lib/audit') {
      return {
        getClientIp: () => '127.0.0.1',
        getUserAgent: () => 'node-test',
        logAuditEvent: async (entry) => {
          auditCalls.push(entry);
        },
      };
    }
    return require(name);
  };

  new Function('require', 'module', 'exports', code)(
    requireLocal,
    module,
    module.exports
  );
  return module.exports;
}

function makeRequest(body) {
  return {
    json: async () => body,
    headers: new Headers(),
  };
}

test('legacy /api/license/verify is disabled and rejects static keys with 410', async () => {
  const auditCalls = [];
  const route = loadVerifyRoute(auditCalls);

  for (const key of ['DEMO-SARUI-30M', 'MAGANGBPS2026', 'SaruiMaster', 'RANDOM']) {
    const res = await route.POST(makeRequest({ key }));
    const json = await res.json();

    assert.equal(res.status, 410);
    assert.equal(json.valid, false);
  }

  assert.equal(auditCalls.length, 4);
  assert.equal(auditCalls[0].isAnomaly, true);
  assert.equal(auditCalls[0].eventType, 'anomaly_unauthorized_api');
});
