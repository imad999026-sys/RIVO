import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User as FirebaseUser,
  type UserCredential,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { APP_RUNTIME_CONFIG } from '../config/appRuntimeConfig';
import { logDebugError } from './debugLog';

const resolvedConfig = APP_RUNTIME_CONFIG.config;

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let initError: string | null = null;

if (APP_RUNTIME_CONFIG.ok) {
  try {
    app = getApps().length
      ? getApp()
      : initializeApp({
          apiKey: resolvedConfig.apiKey,
          authDomain: resolvedConfig.authDomain,
          projectId: resolvedConfig.projectId,
          appId: resolvedConfig.appId,
          storageBucket: resolvedConfig.storageBucket || undefined,
          messagingSenderId: resolvedConfig.messagingSenderId || undefined,
          measurementId: resolvedConfig.measurementId || undefined,
        });
    try {
      // Force WebChannel long-polling so proxied/iframe browser environments do not fail
      // the initial streaming handshake with FirebaseError [code=unavailable].
      firestoreInstance = initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
        resolvedConfig.firestoreDatabaseId
      );
    } catch {
      firestoreInstance = getFirestore(app, resolvedConfig.firestoreDatabaseId);
    }
    authInstance = getAuth(app);
  } catch (err: any) {
    const errMsg = String(err?.message || 'Firebase initialization failed');
    initError = errMsg;
    logDebugError({
      channel: 'config',
      screen: 'Firebase Init',
      message: errMsg,
      stack: err?.stack,
    });
  }
}

export const FIREBASE_RUNTIME_STATUS = {
  ok: APP_RUNTIME_CONFIG.ok && Boolean(app && authInstance && firestoreInstance),
  missingVars: APP_RUNTIME_CONFIG.missingVars,
  initError,
  projectId: resolvedConfig.projectId,
  authDomain: resolvedConfig.authDomain,
  firestoreDatabaseId: resolvedConfig.firestoreDatabaseId,
};

export const db = firestoreInstance as Firestore;
export const auth = authInstance as Auth;

if (typeof window !== 'undefined' && authInstance) {
  void setPersistence(authInstance, browserLocalPersistence).catch(() => {
    // Fallback to Firebase default persistence if storage is restricted (e.g. private browsing).
  });
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({ prompt: 'select_account' });

const GOOGLE_REDIRECT_RETURN_PATH_KEY = 'rivo_google_redirect_return_path';

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isMobileOrStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS/i.test(ua);
  const isStandalone =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as { standalone?: boolean } | undefined)?.standalone);
  return isMobileUa || isStandalone;
}

export function isGoogleSignedInUser(fbUser: FirebaseUser | null | undefined): boolean {
  if (!fbUser || !fbUser.email || !fbUser.emailVerified) return false;
  return Array.isArray(fbUser.providerData)
    ? fbUser.providerData.some((p) => p?.providerId === 'google.com')
    : false;
}

export function saveGoogleRedirectReturnPath(): void {
  if (typeof window === 'undefined') return;
  try {
    const fullPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (fullPath && fullPath.startsWith('/')) {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_RETURN_PATH_KEY, fullPath);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function consumeGoogleRedirectReturnPath(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.sessionStorage.getItem(GOOGLE_REDIRECT_RETURN_PATH_KEY);
    if (saved) {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_PATH_KEY);
      return saved;
    }
  } catch {
    // Ignore storage restrictions
  }
  return null;
}

export interface GoogleSignInResult {
  credential: UserCredential | null;
  redirected: boolean;
}

/**
 * Signs in with Google reliably across desktop, mobile browsers, and installed PWAs.
 * Tries signInWithPopup first (works inside iframes and avoids storage partitioning).
 * On mobile browsers or installed PWAs (outside iframes), falls back automatically to
 * signInWithRedirect when popups are blocked or unsupported.
 */
export async function signInWithGoogleSmart(): Promise<GoogleSignInResult> {
  if (!authInstance) {
    throw new Error('Authentication service is not configured.');
  }
  try {
    const credential = await signInWithPopup(authInstance, googleProvider);
    return { credential, redirected: false };
  } catch (err: any) {
    const code = String(err?.code || '');
    const canRedirectOnMobile =
      !isEmbeddedIframe() &&
      isMobileOrStandalonePwa() &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment');

    if (canRedirectOnMobile) {
      logDebugError({
        channel: 'auth',
        screen: 'Sign In',
        message: `Google popup unavailable on mobile/PWA (${code}); falling back to redirect flow.`,
      });
      saveGoogleRedirectReturnPath();
      await signInWithRedirect(authInstance, googleProvider);
      return { credential: null, redirected: true };
    }
    throw err;
  }
}

export async function reauthenticateWithGoogle(fbUser: FirebaseUser): Promise<UserCredential> {
  return reauthenticateWithPopup(fbUser, googleProvider);
}

/**
 * Maps Firebase Google Sign-In errors to friendly messages safe for the Sign-In screen.
 * Every raw Firebase error code and technical detail is recorded in the Debug log only.
 */
export function formatFirebaseAuthError(err: unknown, _flow: 'google' = 'google'): string {
  const code = String((err as any)?.code || '');
  const rawMsg = err instanceof Error && err.message ? err.message : String(err || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  if (code || rawMsg) {
    logDebugError({
      channel: 'auth',
      screen: 'Sign In',
      message:
        code === 'auth/unauthorized-domain'
          ? `Unauthorized domain (${code}) on "${host}". Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains for project ${resolvedConfig.projectId || 'unknown'}.`
          : `Google sign-in error [${code || 'unknown'}]: ${rawMsg || 'no details'}`,
    });
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return 'This website address is not authorized for Google Sign-In yet. Please open RIVO from the official app link or contact support.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is currently unavailable. Please try again later or contact support.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was closed before finishing. Tap "Continue with Google" to try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Please finish or close it and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Please allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Could not reach Google Sign-In because of a network error. Check your internet connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This Google account has been disabled for RIVO. Please contact support.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google Sign-In is not supported in this browser view. Please open RIVO in Chrome or Safari and try again.';
    default:
      return 'Google sign-in could not be completed. Please try again.';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: authInstance?.currentUser?.uid,
      email: authInstance?.currentUser?.email,
      emailVerified: authInstance?.currentUser?.emailVerified,
      isAnonymous: authInstance?.currentUser?.isAnonymous,
      tenantId: authInstance?.currentUser?.tenantId,
      providerInfo:
        authInstance?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface DiagnosticsTestReadResult {
  ok: boolean;
  path: string;
  exists?: boolean;
  latencyMs: number;
  errorCode?: string;
  message: string;
}

export async function runDiagnosticsTestRead(uid?: string | null): Promise<DiagnosticsTestReadResult> {
  const startedAt = Date.now();
  if (!firestoreInstance) {
    return {
      ok: false,
      path: 'firestore',
      latencyMs: 0,
      errorCode: 'not-initialized',
      message: 'Firestore is not initialized (missing configuration).',
    };
  }
  const targetPath = uid ? `users/${uid}` : 'test/connection';
  try {
    const ref = uid ? doc(firestoreInstance, 'users', uid) : doc(firestoreInstance, 'test', 'connection');
    const snap = await getDocFromServer(ref);
    return {
      ok: true,
      path: targetPath,
      exists: snap.exists(),
      latencyMs: Date.now() - startedAt,
      message: snap.exists()
        ? `Connected — read ${targetPath} (${Date.now() - startedAt}ms)`
        : `Connected — server reachable, document ${targetPath} not created yet (${Date.now() - startedAt}ms)`,
    };
  } catch (err: any) {
    const code = String(err?.code || 'unknown');
    const msg = String(err?.message || 'Test read failed');
    logDebugError({
      channel: 'config',
      screen: 'Diagnostics',
      message: `Firestore test read (${targetPath}) failed [${code}]: ${msg}`,
    });
    return {
      ok: false,
      path: targetPath,
      latencyMs: Date.now() - startedAt,
      errorCode: code,
      message: `${code}: ${msg}`,
    };
  }
}

async function testConnection() {
  if (!firestoreInstance) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await getDocFromServer(doc(firestoreInstance, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      logDebugError({
        channel: 'config',
        screen: 'Firebase Init',
        message: 'Firestore client appears offline. Verify Firebase configuration.',
      });
    }
  }
}

if (typeof window !== 'undefined' && firestoreInstance) {
  void testConnection();
}

export {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
};
