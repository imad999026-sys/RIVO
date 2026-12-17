import assert from 'assert';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { jwtVerify } from 'jose';

import healthHandler from '../api/health.ts';
import voiceStatusHandler from '../api/voice/status.ts';
import voiceTokenHandler from '../api/voice/token.ts';
import catchAllHandler from '../api/[...path].ts';
import { getVoiceProviderStatus, issueVoiceRoomToken } from '../server/voiceToken.ts';
import { registerUserSession, validateActiveSession } from '../server/sessionService.ts';
import { getStore } from '../server/store.ts';
import { buildReadableHttpMessage } from '../src/lib/api.ts';

async function invokeHandlerViaRealHttp(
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
          const rawChunks: Buffer[] = [];
          for await (const c of req) rawChunks.push(c);
          const rawStr = Buffer.concat(rawChunks).toString('utf8');
          if (rawStr) req.body = JSON.parse(rawStr);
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
  // 1. Verify /api function count <= 12 (Vercel Hobby compatibility)
  const apiFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts')) apiFiles.push(full);
    }
  };
  walk(path.resolve('api'));
  assert(apiFiles.length <= 12 && apiFiles.length === 9, `Expected 9 /api files, got ${apiFiles.length}`);
  console.log('PASS 1: /api function count =', apiFiles.length);

  // 2. GET /api/health + OPTIONS preflight with own-domain CORS
  const rOpt = await invokeHandlerViaRealHttp(healthHandler, {
    method: 'OPTIONS',
    url: '/api/health',
    headers: { origin: 'https://rivo-app.vercel.app' },
  });
  assert.strictEqual(rOpt.status, 204);
  assert.strictEqual(rOpt.headers['access-control-allow-origin'], 'https://rivo-app.vercel.app');

  const rHealth = await invokeHandlerViaRealHttp(healthHandler, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://rivo-app.vercel.app' },
  });
  assert.strictEqual(rHealth.status, 200, `health: ${rHealth.text}`);
  assert.strictEqual(rHealth.json?.status, 'ok');
  assert.strictEqual(rHealth.json?.runtime, 'vercel-serverless');
  assert.strictEqual(rHealth.headers['access-control-allow-origin'], 'https://rivo-app.vercel.app');
  assert(String(rHealth.headers['access-control-allow-headers']).includes('X-Rivo-Session-Id'));
  console.log('PASS 2: /api/health 200 + OPTIONS 204 + strict own-origin CORS');

  // 3. Untrusted origin receives NO Access-Control-Allow-Origin and never *
  const rEvil = await invokeHandlerViaRealHttp(healthHandler, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://evil.attacker.com' },
  });
  assert.strictEqual(rEvil.status, 200);
  assert.strictEqual(rEvil.headers['access-control-allow-origin'], undefined);
  const rEvilOpt = await invokeHandlerViaRealHttp(healthHandler, {
    method: 'OPTIONS',
    url: '/api/health',
    headers: { origin: 'https://evil.attacker.com' },
  });
  assert.strictEqual(rEvilOpt.status, 403);
  assert.strictEqual(rEvilOpt.headers['access-control-allow-origin'], undefined);
  console.log('PASS 3: Untrusted origin blocked from CORS (no wildcard, OPTIONS 403)');

  // 4. Legacy password/RIVO-ID login endpoints are removed and return JSON 404 via catch-all
  const rRemovedGuard = await invokeHandlerViaRealHttp(catchAllHandler, {
    method: 'POST',
    url: '/api/auth/login-guard/check',
    body: { email: 'qa-vercel@example.com' },
    preParseBody: true,
  });
  assert.strictEqual(rRemovedGuard.status, 404);
  assert.strictEqual(rRemovedGuard.json?.code, 'API_NOT_FOUND');

  const rRemovedRivoId = await invokeHandlerViaRealHttp(catchAllHandler, {
    method: 'POST',
    url: '/api/auth/resolve-rivo-id',
    body: { rivoId: 'RV-100001' },
    preParseBody: true,
  });
  assert.strictEqual(rRemovedRivoId.status, 404);
  assert.strictEqual(rRemovedRivoId.json?.code, 'API_NOT_FOUND');
  console.log('PASS 4: Legacy password & RIVO-ID auth endpoints removed (return JSON 404)');

  // 5. Wrong method on /api/health returns structured JSON 405 with Allow header
  const rWrongMethod = await invokeHandlerViaRealHttp(healthHandler, {
    method: 'DELETE',
    url: '/api/health',
  });
  assert.strictEqual(rWrongMethod.status, 405);
  assert(rWrongMethod.json?.error);
  assert(String(rWrongMethod.headers['allow']).includes('GET'));
  console.log('PASS 5: Invalid method returns structured JSON 405 + Allow header');

  // 6. Catch-all /api/index handles rewritten unknown route with JSON 404 (not HTML)
  const r404 = await invokeHandlerViaRealHttp(catchAllHandler, {
    method: 'GET',
    url: '/api/index?__rivo_path=nonexistent/path&foo=bar',
  });
  assert.strictEqual(r404.status, 404, `404: ${r404.status} ${r404.text}`);
  assert.strictEqual(r404.json?.code, 'API_NOT_FOUND');
  console.log('PASS 6: Catch-all unknown /api route returns JSON 404');

  // 7. Unauthenticated /api/voice/status, /api/voice/token, and /api/rooms via catch-all reject with JSON 401
  const rVoiceUnauth = await invokeHandlerViaRealHttp(voiceStatusHandler, {
    method: 'GET',
    url: '/api/voice/status',
  });
  assert.strictEqual(rVoiceUnauth.status, 401);
  const rTokenUnauth = await invokeHandlerViaRealHttp(voiceTokenHandler, {
    method: 'POST',
    url: '/api/voice/token',
    body: { roomId: 'room_1' },
    preParseBody: true,
  });
  assert.strictEqual(rTokenUnauth.status, 401);
  const rRoomsUnauth = await invokeHandlerViaRealHttp(catchAllHandler, {
    method: 'GET',
    url: '/api/index?__rivo_path=rooms',
  });
  assert.strictEqual(rRoomsUnauth.status, 401);
  console.log('PASS 7: /api/voice/status, /api/voice/token, and /api/rooms enforce 401 auth');

  // 8. Voice token signing: Unconfigured -> LiveKit -> Agora
  delete process.env.VOICE_PROVIDER;
  delete process.env.LIVEKIT_URL;
  delete process.env.LIVEKIT_API_KEY;
  delete process.env.LIVEKIT_API_SECRET;
  delete process.env.AGORA_APP_ID;
  delete process.env.AGORA_APP_CERTIFICATE;
  const stUnconf = getVoiceProviderStatus();
  assert.strictEqual(stUnconf.provider, 'livekit');
  assert.strictEqual(stUnconf.configured, false);
  const tokUnconf = await issueVoiceRoomToken({
    roomId: 'rm_qa',
    uid: 'u1',
    displayName: 'A',
    role: 'subscriber',
  });
  assert.strictEqual(tokUnconf.configured, false);
  assert.strictEqual(tokUnconf.error, 'Voice is not configured');

  process.env.VOICE_PROVIDER = 'livekit';
  process.env.LIVEKIT_URL = 'wss://rivo.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'APIqa123456';
  process.env.LIVEKIT_API_SECRET = 'super-secret-livekit-signing-key-32-chars';
  const tokSub = await issueVoiceRoomToken({
    roomId: 'rm_qa',
    uid: 'u1',
    displayName: 'Listener',
    role: 'subscriber',
  });
  assert.strictEqual(tokSub.configured, true);
  assert.strictEqual(tokSub.provider, 'livekit');
  const verifiedSub = await jwtVerify(
    tokSub.token!,
    new TextEncoder().encode(process.env.LIVEKIT_API_SECRET)
  );
  assert.strictEqual((verifiedSub.payload.video as any).canPublish, false);
  assert.strictEqual((verifiedSub.payload.video as any).canSubscribe, true);
  assert.strictEqual((verifiedSub.payload.video as any).room, 'rm_qa');

  const tokPub = await issueVoiceRoomToken({
    roomId: 'rm_qa',
    uid: 'u2',
    displayName: 'Speaker',
    role: 'publisher',
  });
  const verifiedPub = await jwtVerify(
    tokPub.token!,
    new TextEncoder().encode(process.env.LIVEKIT_API_SECRET)
  );
  assert.strictEqual((verifiedPub.payload.video as any).canPublish, true);

  process.env.VOICE_PROVIDER = 'agora';
  process.env.AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
  process.env.AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
  const tokAgora = await issueVoiceRoomToken({
    roomId: 'rm_qa',
    uid: 'u2',
    displayName: 'Speaker',
    role: 'publisher',
  });
  assert.strictEqual(tokAgora.configured, true);
  assert.strictEqual(tokAgora.provider, 'agora');
  assert(tokAgora.token?.startsWith('007'));
  console.log('PASS 8: Voice token signing verified (Unconfigured, LiveKit sub/pub JWT, Agora 007)');

  // 9. Single-device latest-login-wins + serverless cold-start rehydration
  const regA = registerUserSession({
    uid: 'qa_single_dev',
    email: 'qa@rivo.app',
    userAgent: 'Mozilla/5.0 (iPhone)',
  });
  assert.strictEqual(
    validateActiveSession({ uid: 'qa_single_dev', sessionId: regA.session.activeSessionId }).ok,
    true
  );
  const regB = registerUserSession({
    uid: 'qa_single_dev',
    email: 'qa@rivo.app',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
  });
  const checkA = validateActiveSession({
    uid: 'qa_single_dev',
    sessionId: regA.session.activeSessionId,
  });
  assert.strictEqual(checkA.ok, false);
  assert.strictEqual((checkA as any).code, 'SESSION_REPLACED');
  assert.strictEqual(
    validateActiveSession({ uid: 'qa_single_dev', sessionId: regB.session.activeSessionId }).ok,
    true
  );

  delete getStore().userSessions!['qa_single_dev'];
  assert.strictEqual(
    validateActiveSession({ uid: 'qa_single_dev', sessionId: regB.session.activeSessionId }).ok,
    true
  );
  delete getStore().userSessions!['qa_single_dev'];
  assert.strictEqual(
    validateActiveSession({
      uid: 'qa_single_dev',
      sessionId: 'sess_fake.00000000.123.deadbeefdeadbeef',
    }).ok,
    false
  );
  console.log('PASS 9: Single-device latest-login-wins & signed cold-start rehydration verified');

  // 10. Friendly HTTP error messages (401/403/404/405/429/500)
  assert.strictEqual(
    buildReadableHttpMessage(405, {}, '/api/auth/sync', true),
    'Server is not reachable, please try again.'
  );
  assert.strictEqual(
    buildReadableHttpMessage(500, {}, '/api/auth/sync', false),
    'Server is not reachable, please try again.'
  );
  assert.strictEqual(
    buildReadableHttpMessage(401, {}, '/api/auth/sync', false),
    'Session expired. Please sign in again.'
  );
  assert.strictEqual(
    buildReadableHttpMessage(403, {}, '/api/admin/users', false),
    'You do not have permission to perform this action.'
  );
  assert.strictEqual(
    buildReadableHttpMessage(404, {}, '/api/rooms/abc', false),
    'This room is no longer available.'
  );
  assert.strictEqual(
    buildReadableHttpMessage(429, {}, '/api/auth/sync', false),
    'Too many requests. Please wait a moment and try again.'
  );
  console.log('PASS 10: Friendly HTTP error messages verified across 401/403/404/405/429/500');

  console.log('ALL 10 QA CHECKS PASSED!');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('QA FAILED:', err);
    process.exit(1);
  });
