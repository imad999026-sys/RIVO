import type { IncomingMessage, ServerResponse } from 'http';
import type express from 'express';
import { createRivoApiApp } from '../server.ts';
import { applyStrictCorsAndSecurityHeaders } from './runtimePaths.ts';
import {
  flushStoreToRemoteIfDirty,
  hydrateStoreFromRemoteIfConfigured,
} from './store.ts';

export type VercelNodeRequest = IncomingMessage & {
  url?: string;
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  cookies?: Record<string, string>;
  _body?: boolean;
};

export type VercelNodeResponse = ServerResponse & {
  status?: (code: number) => VercelNodeResponse;
  json?: (body: unknown) => VercelNodeResponse;
  send?: (body: unknown) => VercelNodeResponse;
};

let cachedApp: express.Express | null = null;

function getExpressApp(): express.Express {
  if (!cachedApp) {
    cachedApp = createRivoApiApp();
  }
  return cachedApp;
}

/**
 * Reconstructs the canonical `/api/...` path + query string for Express routing,
 * handling direct Vercel routes (`/api/health`, `/api/auth/sync`), native catch-all
 * routes (`/api/[...path].ts`), and optional legacy `__rivo_path` params.
 */
function normalizeApiRequestUrl(req: VercelNodeRequest, forcedApiPath?: string): string {
  const parsed = new URL(req.url || '/', 'http://rivo.local');

  let targetPath = parsed.pathname;
  if (forcedApiPath) {
    targetPath = forcedApiPath.startsWith('/') ? forcedApiPath : `/${forcedApiPath}`;
  } else {
    const rewritePathParam =
      parsed.searchParams.get('__rivo_path') ||
      (Array.isArray(req.query?.__rivo_path)
        ? req.query?.__rivo_path.join('/')
        : typeof req.query?.__rivo_path === 'string'
          ? req.query.__rivo_path
          : '');
    const catchAllQueryParam =
      req.query?.['...path'] ??
      (targetPath === '/api/[...path]' || targetPath === '/api' ? req.query?.path : undefined);
    const catchAllSegments = Array.isArray(catchAllQueryParam)
      ? catchAllQueryParam.join('/')
      : typeof catchAllQueryParam === 'string'
        ? catchAllQueryParam
        : '';

    if (rewritePathParam) {
      const cleaned = rewritePathParam.replace(/^\/+/, '');
      targetPath = cleaned.startsWith('api/') ? `/${cleaned}` : `/api/${cleaned}`;
    } else if (catchAllSegments && (targetPath === '/api/[...path]' || targetPath === '/api')) {
      const cleaned = catchAllSegments.replace(/^\/+/, '');
      targetPath = cleaned.startsWith('api/') ? `/${cleaned}` : `/api/${cleaned}`;
    } else if (!targetPath.startsWith('/api')) {
      targetPath = `/api${targetPath.startsWith('/') ? targetPath : `/${targetPath}`}`;
    }
  }

  parsed.searchParams.delete('__rivo_path');
  parsed.searchParams.delete('...path');
  const queryString = parsed.searchParams.toString();
  return queryString ? `${targetPath}?${queryString}` : targetPath;
}

/**
 * Shared Vercel Serverless Function handler for all RIVO `/api/*` endpoints.
 * - Enforces strict domain-only CORS (never `*`) and handles OPTIONS preflight.
 * - Hydrates optional shared remote store (Upstash/Vercel KV) on cold start.
 * - Preserves Vercel pre-parsed `req.body` without stalling Express `body-parser`.
 * - Dispatches through the full Express API router (auth, validation, rate limits, RBAC).
 * - Flushes dirty store mutations to optional remote KV before completing response.
 */
export async function handleVercelApiRequest(
  req: VercelNodeRequest,
  res: VercelNodeResponse,
  options?: { forcedApiPath?: string; allowedMethods?: string[] }
): Promise<void> {
  // Ensure strict security headers & domain-only CORS on every response including OPTIONS
  const corsResult = applyStrictCorsAndSecurityHeaders(req, res);
  if (corsResult.isPreflight) {
    return;
  }

  const method = String(req.method || 'GET').toUpperCase();
  if (options?.allowedMethods && !options.allowedMethods.includes(method)) {
    res.setHeader('Allow', [...options.allowedMethods, 'OPTIONS'].join(', '));
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: `Method ${method} is not allowed on this endpoint.`,
        allowedMethods: options.allowedMethods,
      })
    );
    return;
  }

  try {
    await hydrateStoreFromRemoteIfConfigured();

    // Normalize URL for Express routing while preserving query parameters
    req.url = normalizeApiRequestUrl(req, options?.forcedApiPath);

    // Vercel's Node.js runtime may pre-parse JSON bodies and end the stream.
    // Mark req._body = true so express.json() reuses the already-parsed object instead of hanging.
    if (
      req.body !== undefined &&
      req.body !== null &&
      typeof req.body === 'object' &&
      !Buffer.isBuffer(req.body)
    ) {
      req._body = true;
    }

    const app = getExpressApp();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };

      res.once('finish', () => done());
      res.once('close', () => done());

      app(req as unknown as express.Request, res as unknown as express.Response, (err?: unknown) => {
        if (err) {
          done(err);
          return;
        }
        if (!res.writableEnded) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'API route not found.' }));
        }
        done();
      });
    });

    await flushStoreToRemoteIfDirty();
  } catch (err: any) {
    console.error('[RIVO VERCEL API ERROR]', req.method, req.url, err);
    if (!res.writableEnded) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'Internal server error.',
          code: 'SERVERLESS_ERROR',
        })
      );
    }
  }
}

export function createVercelRouteHandler(options?: {
  forcedApiPath?: string;
  allowedMethods?: string[];
}) {
  return async function handler(req: VercelNodeRequest, res: VercelNodeResponse): Promise<void> {
    await handleVercelApiRequest(req, res, options);
  };
}
