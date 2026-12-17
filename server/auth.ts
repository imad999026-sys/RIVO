import type { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '../firebase-applet-config.json';
import type { AdminRole } from '../src/types/rivo.ts';
import { getAdminRoleForUser, BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from './store.ts';
import { validateActiveSession } from './sessionService.ts';

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const JWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string;
  googleUserId: string;
  signInProvider: string;
  tokenClaimRole?: 'admin' | 'superAdmin' | null;
  tokenIatSec?: number;
}

export interface AuthedRequest extends Request {
  authUser?: VerifiedAuthUser;
  adminRole?: AdminRole | null;
  sessionId?: string;
}

function extractTokenAdminClaim(payload: Record<string, unknown>): 'admin' | 'superAdmin' | null {
  if (payload.superAdmin === true || payload.role === 'superAdmin' || payload.role === 'SUPER_ADMIN') {
    return 'superAdmin';
  }
  if (payload.admin === true || payload.role === 'admin' || payload.role === 'ADMIN') {
    return 'admin';
  }
  return null;
}

export async function verifyFirebaseToken(token: string): Promise<VerifiedAuthUser> {
  if (!token || token.length > 8192) {
    throw new Error('Invalid token format');
  }
  const projectId = firebaseConfig.projectId;
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  const email = typeof payload.email === 'string' ? payload.email : '';
  const emailVerified = payload.email_verified === true;
  const name = typeof payload.name === 'string' && payload.name.trim()
    ? payload.name.trim()
    : email.split('@')[0] || 'RIVO Member';
  const picture = typeof payload.picture === 'string' ? payload.picture : '';
  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as { sign_in_provider?: unknown; identities?: Record<string, unknown> })
      : undefined;
  const signInProvider =
    typeof firebaseClaim?.sign_in_provider === 'string' ? firebaseClaim.sign_in_provider : '';
  const googleIdentities = Array.isArray(firebaseClaim?.identities?.['google.com'])
    ? (firebaseClaim?.identities?.['google.com'] as unknown[])
    : [];
  const googleUserId = typeof googleIdentities[0] === 'string' ? googleIdentities[0] : '';
  const tokenClaimRole = extractTokenAdminClaim(payload as Record<string, unknown>);
  const tokenIatSec = typeof payload.iat === 'number' ? payload.iat : undefined;

  if (!uid) {
    throw new Error('Missing subject claim in token');
  }

  return {
    uid,
    email,
    emailVerified,
    name,
    picture,
    googleUserId,
    signInProvider,
    tokenClaimRole,
    tokenIatSec,
  };
}

/**
 * Verifies the Firebase Google ID token + verified Gmail/Google email WITHOUT checking the single-device sessionId.
 * Reserved exclusively for session bootstrap (`/api/auth/session/register`) and `/api/auth/session/logout`.
 */
export async function requireAuthFirebaseOnly(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const user = await verifyFirebaseToken(token);
    if (user.signInProvider !== 'google.com') {
      res.status(403).json({
        code: 'GOOGLE_SIGNIN_REQUIRED',
        error: 'Please sign in with Google to access RIVO.',
      });
      return;
    }
    if (!user.email || !user.emailVerified) {
      res.status(403).json({
        code: 'VERIFIED_GOOGLE_EMAIL_REQUIRED',
        error: 'A verified Google account email is required to continue.',
      });
      return;
    }
    req.authUser = user;
    req.adminRole = getAdminRoleForUser(user.uid, user.email, user.emailVerified, user.tokenClaimRole);
    const rawSessionId = req.headers['x-rivo-session-id'];
    req.sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
    next();
  } catch {
    res.status(401).json({
      error: 'Session verification failed. Please sign in again.',
    });
  }
}

/**
 * Authoritative server-side auth middleware for EVERY protected endpoint (including voice tokens and admin routes).
 * Enforces Google-only Firebase JWT validity AND single-device active session matching (no admin bypass).
 */
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const user = await verifyFirebaseToken(token);
    if (user.signInProvider !== 'google.com') {
      res.status(403).json({
        code: 'GOOGLE_SIGNIN_REQUIRED',
        error: 'Please sign in with Google to access RIVO.',
      });
      return;
    }
    if (!user.email || !user.emailVerified) {
      res.status(403).json({
        code: 'VERIFIED_GOOGLE_EMAIL_REQUIRED',
        error: 'A verified Google account email is required to continue.',
      });
      return;
    }

    const rawSessionId = req.headers['x-rivo-session-id'];
    const sessionId = (Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId || '').trim();
    const check = validateActiveSession({
      uid: user.uid,
      sessionId,
      tokenIatSec: user.tokenIatSec,
    });
    if (!check.ok) {
      res.status(401).json({
        code: check.code,
        error: check.message,
      });
      return;
    }

    req.authUser = user;
    req.adminRole = getAdminRoleForUser(user.uid, user.email, user.emailVerified, user.tokenClaimRole);
    req.sessionId = sessionId;
    next();
  } catch {
    res.status(401).json({
      error: 'Session verification failed. Please sign in again.',
    });
  }
}

export function requireAdminRole(allowedRoles: AdminRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user || !user.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }
    const role = getAdminRoleForUser(user.uid, user.email, user.emailVerified, user.tokenClaimRole);
    if (!role) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    if (role !== 'SUPER_ADMIN' && !allowedRoles.includes(role)) {
      res.status(403).json({
        error: `Access denied. Role ${role} is not permitted for this action.`,
      });
      return;
    }
    req.adminRole = role;
    next();
  };
}

// Sliding-window in-memory rate limiter with automatic expiry pruning to prevent memory leaks
const rateWindowMap = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_KEYS = 20_000;

const rateCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateWindowMap.entries()) {
    if (now > entry.resetAt) {
      rateWindowMap.delete(key);
    }
  }
}, 60_000);
if (typeof rateCleanupTimer.unref === 'function') {
  rateCleanupTimer.unref();
}

export function createRateLimiter(maxRequests: number, windowMs: number, scope?: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const actor = req.authUser?.uid ? `uid:${req.authUser.uid}` : `ip:${ip}`;
    const bucket = scope || req.baseUrl || req.path;
    const key = `${actor}:${bucket}`;
    const now = Date.now();

    if (rateWindowMap.size > MAX_RATE_KEYS) {
      for (const [k, v] of rateWindowMap.entries()) {
        if (now > v.resetAt) rateWindowMap.delete(k);
        if (rateWindowMap.size <= MAX_RATE_KEYS * 0.8) break;
      }
    }

    const record = rateWindowMap.get(key);
    if (!record || now > record.resetAt) {
      rateWindowMap.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (record.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
      });
      return;
    }

    record.count += 1;
    next();
  };
}

export function isBootstrappedAdminEmail(email: string, emailVerified: boolean): boolean {
  return emailVerified && email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase();
}
