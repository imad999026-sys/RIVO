import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';

/**
 * Returns true when running inside a serverless environment (Vercel Functions / AWS Lambda)
 * where process.cwd() is read-only and only /tmp is writable.
 */
export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.RIVO_SERVERLESS === '1'
  );
}

/**
 * Resolves a writable data directory on both local/container servers (`./data`)
 * and Vercel Serverless Functions (`/tmp/rivo-data`).
 */
export function getWritableDataDir(...subpaths: string[]): string {
  const customBase = String(process.env.RIVO_DATA_DIR || '').trim();
  const base = customBase
    ? path.resolve(customBase)
    : isServerlessRuntime()
      ? path.join('/tmp', 'rivo-data')
      : path.resolve(process.cwd(), 'data');
  return path.join(base, ...subpaths);
}

/**
 * Resolves the static public/ directory where bundled shop assets live.
 */
export function getPublicDir(...subpaths: string[]): string {
  return path.join(path.resolve(process.cwd(), 'public'), ...subpaths);
}

function normalizeOrigin(raw?: string | null): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.toLowerCase();
  return `https://${trimmed}`.toLowerCase();
}

/**
 * Strict domain-only CORS check (never emits Access-Control-Allow-Origin: *).
 * Permits same-origin, APP_URL, VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL,
 * comma-separated ALLOWED_ORIGINS, and local dev loopback origins.
 */
export function isOriginAllowed(
  originHeader: string | undefined,
  req: Pick<IncomingMessage, 'headers'> & { protocol?: string }
): boolean {
  if (!originHeader) return false;
  const origin = normalizeOrigin(originHeader);
  if (!origin) return false;

  const allowed = new Set<string>();

  const configuredAppUrl = normalizeOrigin(process.env.APP_URL);
  if (configuredAppUrl) allowed.add(configuredAppUrl);

  const webOrigin = normalizeOrigin(process.env.WEB_ORIGIN || process.env.VITE_WEB_ORIGIN);
  if (webOrigin) allowed.add(webOrigin);

  const vercelUrl = normalizeOrigin(process.env.VERCEL_URL);
  if (vercelUrl) allowed.add(vercelUrl);

  const vercelProdUrl = normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercelProdUrl) allowed.add(vercelProdUrl);

  const vercelBranchUrl = normalizeOrigin(process.env.VERCEL_BRANCH_URL);
  if (vercelBranchUrl) allowed.add(vercelBranchUrl);

  const extraList = String(process.env.ALLOWED_ORIGINS || '').trim();
  if (extraList) {
    for (const part of extraList.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized) allowed.add(normalized);
    }
  }

  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const reqHost = String(Array.isArray(rawHost) ? rawHost[0] : rawHost)
    .split(',')[0]
    .trim();
  const rawProto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const reqProto = String(Array.isArray(rawProto) ? rawProto[0] : rawProto)
    .split(',')[0]
    .trim();
  if (reqHost) {
    allowed.add(`${reqProto}://${reqHost}`.toLowerCase());
    allowed.add(`https://${reqHost}`.toLowerCase());
    allowed.add(`http://${reqHost}`.toLowerCase());
  }

  if (allowed.has(origin)) {
    return true;
  }

  // Allow local loopback dev origins
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return true;
  }

  return false;
}

export const RIVO_CORS_ALLOWED_HEADERS =
  'Authorization, Content-Type, Idempotency-Key, X-Rivo-Session-Id, X-Rivo-Device-Token';
export const RIVO_CORS_ALLOWED_METHODS = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';

export function applyStrictCorsAndSecurityHeaders(
  req: Pick<IncomingMessage, 'headers' | 'method'> & { protocol?: string },
  res: ServerResponse
): { isPreflight: boolean; originAllowed: boolean } {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  const rawOrigin = req.headers.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  let originAllowed = false;

  if (origin && isOriginAllowed(origin, req)) {
    originAllowed = true;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', RIVO_CORS_ALLOWED_HEADERS);
    res.setHeader('Access-Control-Allow-Methods', RIVO_CORS_ALLOWED_METHODS);
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = origin && !originAllowed ? 403 : 204;
    res.end();
    return { isPreflight: true, originAllowed };
  }

  return { isPreflight: false, originAllowed };
}
