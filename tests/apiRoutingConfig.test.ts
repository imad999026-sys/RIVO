/**
 * RIVO Production API & WebSocket Routing QA Suite.
 *
 * Verifies:
 * 1. VITE_API_URL is the single production API base URL (trailing slashes normalized).
 * 2. /api/health and all core endpoints resolve to https://rivo-1-gs24.onrender.com/...
 * 3. WebSocket resolves to wss://rivo-1-gs24.onrender.com/ws.
 * 4. Frontend origin (https://rivo-app-r7bg.onrender.com) is strictly rejected in config & helpers.
 * 5. Production refuses to fall back to window.location.origin when VITE_API_URL is unset.
 * 6. Local development preserves relative same-origin /api/* behavior when VITE_API_URL is unset.
 * 7. Direct fetch() calls in HelpSupportSheet and CreateGiftScreen use resolveApiUrl().
 * 8. vite.config.ts build-time guard fails on missing (Render), invalid, or frontend-origin VITE_API_URL.
 */
import assert from 'assert';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  normalizeAndValidateApiBaseUrl,
  RIVO_PRODUCTION_BACKEND_ORIGIN,
  RIVO_PRODUCTION_FRONTEND_ORIGIN,
} from '../src/config/appRuntimeConfig.ts';
import { resolveApiUrl, resolveWebSocketUrl } from '../src/lib/api.ts';

function runViteBuild(envOverrides: Record<string, string | undefined>): {
  ok: boolean;
  output: string;
} {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VITE_API_URL;
  delete env.RENDER;
  delete env.RENDER_SERVICE_ID;
  delete env.RENDER_EXTERNAL_URL;
  delete env.VERCEL;
  delete env.REQUIRE_VITE_API_URL;
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  try {
    const out = execFileSync(process.execPath, ['./node_modules/vite/bin/vite.js', 'build'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    return { ok: true, output: out };
  } catch (err: any) {
    return {
      ok: false,
      output: `${err?.stdout || ''}\n${err?.stderr || ''}`,
    };
  }
}

async function main() {
  // 1. Origin normalization & validation
  assert.strictEqual(
    normalizeAndValidateApiBaseUrl('https://rivo-1-gs24.onrender.com///', {
      isProductionRuntime: true,
      frontendOrigin: RIVO_PRODUCTION_FRONTEND_ORIGIN,
    }),
    RIVO_PRODUCTION_BACKEND_ORIGIN
  );
  assert.strictEqual(
    normalizeAndValidateApiBaseUrl('', { isProductionRuntime: true }),
    ''
  );
  assert.strictEqual(
    normalizeAndValidateApiBaseUrl('http://localhost:3000/', {
      isProductionRuntime: false,
    }),
    'http://localhost:3000'
  );

  // Reject frontend origin, invalid URLs, paths, credentials, and insecure prod URLs
  assert.throws(
    () =>
      normalizeAndValidateApiBaseUrl(RIVO_PRODUCTION_FRONTEND_ORIGIN, {
        isProductionRuntime: true,
      }),
    /not the frontend origin/i
  );
  assert.throws(
    () =>
      normalizeAndValidateApiBaseUrl('https://rivo-app-r7bg.onrender.com/', {
        isProductionRuntime: false,
      }),
    /not the frontend origin/i
  );
  assert.throws(
    () => normalizeAndValidateApiBaseUrl('/api', { isProductionRuntime: true }),
    /Invalid VITE_API_URL/i
  );
  assert.throws(
    () =>
      normalizeAndValidateApiBaseUrl('https://rivo-1-gs24.onrender.com/api', {
        isProductionRuntime: true,
      }),
    /without path/i
  );
  assert.throws(
    () =>
      normalizeAndValidateApiBaseUrl('http://rivo-1-gs24.onrender.com', {
        isProductionRuntime: true,
      }),
    /must use https:\/\//i
  );
  assert.throws(
    () =>
      normalizeAndValidateApiBaseUrl('https://user:pass@rivo-1-gs24.onrender.com', {
        isProductionRuntime: true,
      }),
    /credentials/i
  );
  console.log('PASS [1/6] normalizeAndValidateApiBaseUrl rules');

  // 2. HTTP endpoint resolution (production)
  const endpoints = [
    '/api/health',
    '/api/auth/sync',
    '/api/auth/session/register',
    '/api/auth/session/current',
    '/api/profile',
    '/api/wallet/ledger?limit=20',
    '/api/rooms/join',
    '/api/games/lobbies',
    '/api/admin/backup',
    '/api/media/support/asset_123',
    '/api/gifts/community/upload/tok_abc',
  ];
  for (const ep of endpoints) {
    assert.strictEqual(
      resolveApiUrl(ep, {
        apiBaseUrl: RIVO_PRODUCTION_BACKEND_ORIGIN,
        environmentName: 'production',
      }),
      `${RIVO_PRODUCTION_BACKEND_ORIGIN}${ep}`
    );
  }
  assert.strictEqual(
    resolveApiUrl('/api/health', {
      apiBaseUrl: `${RIVO_PRODUCTION_BACKEND_ORIGIN}/`,
      environmentName: 'production',
    }),
    'https://rivo-1-gs24.onrender.com/api/health'
  );
  console.log('PASS [2/6] All core API endpoints resolve to https://rivo-1-gs24.onrender.com');

  // 3. No fallback to frontend origin in production; preserve local dev
  assert.throws(
    () =>
      resolveApiUrl('/api/health', {
        apiBaseUrl: '',
        environmentName: 'production',
      }),
    /VITE_API_URL is not configured/i
  );
  assert.throws(
    () =>
      resolveApiUrl('/api/health', {
        apiBaseUrl: RIVO_PRODUCTION_FRONTEND_ORIGIN,
        environmentName: 'production',
      }),
    /not the frontend origin/i
  );
  assert.strictEqual(
    resolveApiUrl('/api/health', {
      apiBaseUrl: '',
      environmentName: 'development',
    }),
    '/api/health'
  );
  console.log('PASS [3/6] Production forbids fallback; local development preserved');

  // 4. WebSocket URL resolution
  assert.strictEqual(
    resolveWebSocketUrl({
      wsBaseUrl: '',
      apiBaseUrl: RIVO_PRODUCTION_BACKEND_ORIGIN,
      environmentName: 'production',
    }),
    'wss://rivo-1-gs24.onrender.com/ws'
  );
  assert.strictEqual(
    resolveWebSocketUrl({
      wsBaseUrl: 'wss://ws.rivo-1-gs24.onrender.com',
      apiBaseUrl: RIVO_PRODUCTION_BACKEND_ORIGIN,
      environmentName: 'production',
    }),
    'wss://ws.rivo-1-gs24.onrender.com/ws'
  );
  assert.throws(
    () =>
      resolveWebSocketUrl({
        wsBaseUrl: '',
        apiBaseUrl: '',
        environmentName: 'production',
      }),
    /VITE_API_URL is not configured/i
  );
  assert.throws(
    () =>
      resolveWebSocketUrl({
        wsBaseUrl: 'wss://rivo-app-r7bg.onrender.com/ws',
        apiBaseUrl: RIVO_PRODUCTION_BACKEND_ORIGIN,
        environmentName: 'production',
      }),
    /not the frontend origin/i
  );
  console.log('PASS [4/6] WebSocket resolves to wss://rivo-1-gs24.onrender.com/ws and rejects invalid/frontend origin');

  // 5. Source audit: no remaining VITE_API_BASE_URL usage or unwrapped direct API fetch calls
  const srcFiles = [
    'src/config/appRuntimeConfig.ts',
    'src/lib/api.ts',
    'src/components/HelpSupportSheet.tsx',
    'src/components/CreateGiftScreen.tsx',
    'src/components/DiagnosticsPage.tsx',
  ];
  for (const rel of srcFiles) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(
      !content.includes('VITE_API_BASE_URL'),
      `Stale VITE_API_BASE_URL reference found in ${rel}`
    );
  }
  assert.ok(
    fs.readFileSync(path.resolve('src/components/HelpSupportSheet.tsx'), 'utf8').includes('fetch(resolveApiUrl(url)'),
    'HelpSupportSheet must wrap support attachment fetch in resolveApiUrl'
  );
  assert.ok(
    fs.readFileSync(path.resolve('src/components/CreateGiftScreen.tsx'), 'utf8').includes('fetch(resolveApiUrl(ticket.uploadUrl)'),
    'CreateGiftScreen must wrap signed gift upload fetch in resolveApiUrl'
  );
  console.log('PASS [5/6] Source uses single VITE_API_URL and routes direct fetch calls via resolveApiUrl');

  // 6. Vite production build-time guard checks
  const missingOnRender = runViteBuild({ RENDER: 'true' });
  assert.strictEqual(missingOnRender.ok, false, 'Build must fail on Render when VITE_API_URL is missing');
  assert.match(missingOnRender.output, /VITE_API_URL is required/i);

  const frontendOriginBuild = runViteBuild({
    RENDER: 'true',
    VITE_API_URL: RIVO_PRODUCTION_FRONTEND_ORIGIN,
  });
  assert.strictEqual(frontendOriginBuild.ok, false, 'Build must fail when VITE_API_URL equals frontend origin');
  assert.match(frontendOriginBuild.output, /not the frontend origin/i);

  const frontendOriginLocalBuild = runViteBuild({
    VITE_API_URL: RIVO_PRODUCTION_FRONTEND_ORIGIN,
  });
  assert.strictEqual(
    frontendOriginLocalBuild.ok,
    false,
    'Build must ALWAYS fail when VITE_API_URL equals frontend origin even outside Render'
  );

  const validProdBuild = runViteBuild({
    RENDER: 'true',
    VITE_API_URL: RIVO_PRODUCTION_BACKEND_ORIGIN,
  });
  assert.strictEqual(
    validProdBuild.ok,
    true,
    `Expected Render build with valid VITE_API_URL to pass:\n${validProdBuild.output}`
  );
  assert.match(validProdBuild.output, /VITE_API_URL verified: https:\/\/rivo-1-gs24\.onrender\.com/);
  console.log('PASS [6/6] Vite build-time guard verified (missing/frontend blocked, backend passes)');

  console.log('\nALL API ROUTING CHECKS PASSED (6/6)');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
