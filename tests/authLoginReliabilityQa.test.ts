import assert from 'assert';
import fs from 'fs';
import http from 'http';
import path from 'path';

process.env.RIVO_SERVERLESS = '1';
process.env.VERCEL_PROJECT_PRODUCTION_URL = 'rivo-app.vercel.app';
process.env.RIVO_NO_LISTEN = '1';

import healthHandler from '../api/health.ts';
import catchAllHandler from '../api/[...path].ts';
import {
  registerUserSession,
  rotateSessionSignOutOthers,
  validateActiveSession,
} from '../server/sessionService.ts';
import { ensureUserRecord, getStore, persistStore } from '../server/store.ts';
import {
  buildReadableHttpMessage,
  formatSignInHttpError,
  SERVER_UNREACHABLE_SIGNIN_MESSAGE,
} from '../src/lib/api.ts';

async function invokeHandler(
  handler: (req: any, res: any) => Promise<void> | void,
  opts: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: unknown;
    preParseBody?: boolean;
  }
) {
  return new Promise<{
    status: number;
    headers: Record<string, string>;
    text: string;
    json: any;
  }>((resolve, reject) => {
    const srv = http.createServer(async (req: any, res: any) => {
      try {
        if (opts.preParseBody) {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c);
          const raw = Buffer.concat(chunks).toString('utf8');
          if (raw) req.body = JSON.parse(raw);
        }
        await handler(req, res);
      } catch (err) {
        if (!res.writableEnded) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      }
    });
    srv.listen(0, '127.0.0.1', async () => {
      const addr = srv.address() as { port: number };
      try {
        const resp = await fetch(`http://127.0.0.1:${addr.port}${opts.url || '/'}`, {
          method: opts.method || 'GET',
          headers: {
            ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(opts.headers || {}),
          },
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });
        const text = await resp.text();
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        const headers: Record<string, string> = {};
        resp.headers.forEach((v, k) => {
          headers[k.toLowerCase()] = v;
        });
        srv.close(() => resolve({ status: resp.status, headers, text, json }));
      } catch (err) {
        srv.close(() => reject(err));
      }
    });
  });
}

async function run() {
  const store = getStore();
  const testUid = 'qa_login_rel_google_user';
  const testEmail = 'qa.login.reliability@gmail.com';

  try {
    // 1. Verify vercel.json NEVER rewrites /api/* and ONLY rewrites non-/api paths to /index.html
    const vercelCfg = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
    const rewrites: Array<{ source: string; destination: string }> = vercelCfg.rewrites || [];
    const apiRewrites = rewrites.filter((r) => r.source.startsWith('/api'));
    assert.strictEqual(
      apiRewrites.length,
      0,
      `vercel.json must not rewrite /api/* paths, found: ${JSON.stringify(apiRewrites)}`
    );
    const spaRewrite = rewrites.find((r) => r.destination === '/index.html');
    assert(spaRewrite, 'vercel.json must rewrite non-/api paths to /index.html');
    assert(
      spaRewrite.source.includes('?!api'),
      `SPA rewrite must exclude /api paths, got: ${spaRewrite.source}`
    );
    assert(fs.existsSync(path.resolve('api/[...path].ts')), 'Native /api/[...path].ts catch-all must exist');
    assert(fs.existsSync(path.resolve('api/health.ts')), '/api/health.ts must exist');
    console.log('PASS 1: vercel.json excludes /api/* from rewrites and native /api/[...path].ts is active');

    // 2. GET /api/health returns 200 JSON + no-store + strict web-origin CORS (no wildcard)
    const healthRes = await invokeHandler(healthHandler, {
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://rivo-app.vercel.app' },
    });
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.json?.status, 'ok');
    assert(String(healthRes.headers['cache-control'] || '').includes('no-store'));
    assert.strictEqual(healthRes.headers['access-control-allow-origin'], 'https://rivo-app.vercel.app');

    const badCorsOpt = await invokeHandler(healthHandler, {
      method: 'OPTIONS',
      url: '/api/health',
      headers: { origin: 'https://malicious.example.org' },
    });
    assert.strictEqual(badCorsOpt.status, 403);
    assert.strictEqual(badCorsOpt.headers['access-control-allow-origin'], undefined);
    console.log('PASS 2: GET /api/health 200 + Cache-Control: no-store + strict CORS');

    // 3. Friendly sign-in error mapping for 0, 401, 403, 404, 405, 409, 429, 500, 503
    const statuses = [0, 401, 403, 404, 405, 409, 429, 500, 503];
    for (const st of statuses) {
      const msg = formatSignInHttpError(st, {
        error:
          st === 405
            ? 'Action could not be completed (HTTP 405)'
            : st === 404
              ? 'The requested item or room could not be found.'
              : undefined,
      });
      assert(!/HTTP\s*\d{3}/i.test(msg), `Raw HTTP code leaked for ${st}: ${msg}`);
      assert(!/room|item/i.test(msg), `Room/item error leaked onto Sign-In for ${st}: ${msg}`);
      assert(msg.length > 8, `Friendly message too short for ${st}: ${msg}`);
    }
    assert.strictEqual(formatSignInHttpError(405, {}), SERVER_UNREACHABLE_SIGNIN_MESSAGE);
    assert.strictEqual(formatSignInHttpError(404, {}), SERVER_UNREACHABLE_SIGNIN_MESSAGE);
    assert.strictEqual(formatSignInHttpError(500, {}), SERVER_UNREACHABLE_SIGNIN_MESSAGE);
    assert.strictEqual(formatSignInHttpError(503, {}), SERVER_UNREACHABLE_SIGNIN_MESSAGE);
    assert(buildReadableHttpMessage(409, {}, '/api/auth/session/register', false).includes('conflict'));
    console.log('PASS 3: Friendly sign-in error mapping covers 401/403/404/405/409/429/5xx with zero raw codes');

    // 4. Google user gets RV-xxxxxx and removed email/RIVO-ID endpoints return 404
    const createdUser = ensureUserRecord({
      uid: testUid,
      email: testEmail,
      emailVerified: true,
      username: 'QA Google User',
      avatarUrl: '',
      googleUserId: 'google-sub-qa-rel-1',
    });
    assert(/^RV-\d+$/.test(createdUser.rivoId));
    assert.strictEqual(createdUser.authProvider, 'google.com');

    for (const removedUrl of [
      '/api/auth/resolve-rivo-id',
      '/api/auth/login-guard/check',
      '/api/auth/login-guard/failure',
      '/api/auth/login-guard/success',
      '/api/auth/session/password-changed',
    ]) {
      const r = await invokeHandler(catchAllHandler, {
        method: 'POST',
        url: removedUrl,
        body: {},
        preParseBody: true,
      });
      assert.strictEqual(r.status, 404, `${removedUrl} must be removed (expected 404, got ${r.status})`);
    }
    console.log('PASS 4: Google user creation + removed password/RIVO-ID auth endpoints return 404');

    // 5. One account on one device at a time (latest login wins) + Sign out of other devices
    const devA = registerUserSession({
      uid: testUid,
      email: testEmail,
      adminRole: null,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
      ip: '127.0.0.1',
      headers: {},
    });
    assert.strictEqual(
      validateActiveSession({
        uid: testUid,
        sessionId: devA.session.activeSessionId,
      }).ok,
      true
    );

    const devB = registerUserSession({
      uid: testUid,
      email: testEmail,
      adminRole: null,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0',
      ip: '127.0.0.1',
      headers: {},
    });
    assert.strictEqual(devB.displacedSessionId, devA.session.activeSessionId);
    const oldCheck = validateActiveSession({
      uid: testUid,
      sessionId: devA.session.activeSessionId,
    });
    assert.strictEqual(oldCheck.ok, false);
    assert.strictEqual(oldCheck.code, 'SESSION_REPLACED');

    const rotated = rotateSessionSignOutOthers({
      uid: testUid,
      email: testEmail,
      signedDeviceToken: devB.signedDeviceToken,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0',
      ip: '127.0.0.1',
      headers: {},
      reason: 'SIGN_OUT_OTHERS',
    });
    assert.strictEqual(
      validateActiveSession({ uid: testUid, sessionId: devB.session.activeSessionId }).ok,
      false
    );
    assert.strictEqual(
      validateActiveSession({ uid: testUid, sessionId: rotated.session.activeSessionId }).ok,
      true
    );
    console.log('PASS 5: Single-device latest-login-wins + Sign out of other devices verified');

    // 6. Unknown /api route returns JSON 404 (never HTML or 405)
    const unknownApi = await invokeHandler(catchAllHandler, {
      method: 'POST',
      url: '/api/nonexistent/endpoint',
      body: {},
      preParseBody: true,
    });
    assert.strictEqual(unknownApi.status, 404);
    assert.strictEqual(unknownApi.json?.code, 'API_NOT_FOUND');
    console.log('PASS 6: Unknown /api/* returns structured JSON 404 (never static 405 or HTML)');

    console.log('ALL 6 LOGIN RELIABILITY QA SUITES PASSED!');
  } finally {
    delete store.users[testUid];
    delete store.wallets[testUid];
    if (store.userSessions) {
      delete store.userSessions[testUid];
    }
    persistStore();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LOGIN RELIABILITY QA FAILED:', err);
    process.exit(1);
  });
