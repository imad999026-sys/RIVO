import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, deleteUser, type User as FirebaseUser } from 'firebase/auth';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  consumeGoogleRedirectReturnPath,
  db,
  FIREBASE_RUNTIME_STATUS,
  formatFirebaseAuthError,
  getRedirectResult,
  handleFirestoreError,
  isGoogleSignedInUser,
  OperationType,
  reauthenticateWithGoogle,
  signOut,
} from '../lib/firebase';
import {
  apiRequest,
  checkServerHealth,
  clearActiveSessionState,
  formatSignInHttpError,
  getActiveSessionId,
  getStoredDeviceToken,
  rivoSocket,
  SERVER_UNREACHABLE_SIGNIN_MESSAGE,
  setActiveSessionId,
  setSessionInvalidatedHandler,
  setStoredDeviceToken,
  type RivoApiError,
} from '../lib/api';
import { logDebugError, setDebugAdminAccess } from '../lib/debugLog';
import { SESSION_REPLACED_MESSAGE, type SingleDeviceLoginPolicy } from '../config/authSessionConfig';
import type { AdminRole, RivoUserRecord, WalletRecord } from '../types/rivo';

export interface CurrentSessionSummary {
  deviceLabel: string;
  deviceModel: string;
  browser: string;
  isMobile: boolean;
  country: string;
  issuedAtMs: number;
  lastActiveAtMs: number;
  loginPolicy: SingleDeviceLoginPolicy;
  inactivityTimeoutDays: number;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  rivoUser: RivoUserRecord | null;
  wallet: WalletRecord | null;
  adminRole: AdminRole | null;
  /** Strictly authentication-channel errors eligible for display on the Sign-In screen */
  authError: string | null;
  clearAuthError: () => void;
  markSignInAttempted: () => void;
  /** Startup /api/health reachability state for the Sign-In screen */
  serverReachable: boolean;
  checkingServer: boolean;
  retryServerHealth: () => Promise<boolean>;
  syncError: string | null;
  needsProfileSetup: boolean;
  sessionReplacedNotice: string | null;
  clearSessionReplacedNotice: () => void;
  currentSession: CurrentSessionSummary | null;
  refreshCurrentSession: () => Promise<CurrentSessionSummary | null>;
  signOutOtherDevices: () => Promise<CurrentSessionSummary | null>;
  registerEvictionCleanup: (fn: () => Promise<void> | void) => () => void;
  completeProfileSetup: (username: string, bio: string) => Promise<void>;
  applyUserUpdate: (user: RivoUserRecord) => Promise<void>;
  refreshAccount: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(!FIREBASE_RUNTIME_STATUS.ok);
  const [rivoUser, setRivoUser] = useState<RivoUserRecord | null>(null);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [serverReachable, setServerReachable] = useState(true);
  const [checkingServer, setCheckingServer] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const [sessionReplacedNotice, setSessionReplacedNotice] = useState<string | null>(null);
  const [currentSession, setCurrentSession] = useState<CurrentSessionSummary | null>(null);

  const evictionCleanupsRef = useRef<Set<() => Promise<void> | void>>(new Set());
  const evictingRef = useRef(false);
  const userInitiatedSignInRef = useRef(false);
  /** Guarantees session registration + initial wallet/account load runs ONCE per sign-in */
  const bootstrappedUidRef = useRef<string | null>(null);
  const bootstrapInFlightRef = useRef<Promise<void> | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const markSignInAttempted = useCallback(() => {
    userInitiatedSignInRef.current = true;
    setAuthError(null);
  }, []);

  const registerEvictionCleanup = useCallback((fn: () => Promise<void> | void) => {
    evictionCleanupsRef.current.add(fn);
    return () => {
      evictionCleanupsRef.current.delete(fn);
    };
  }, []);

  const clearSessionReplacedNotice = useCallback(() => {
    setSessionReplacedNotice(null);
  }, []);

  useEffect(() => {
    setDebugAdminAccess(Boolean(adminRole));
  }, [adminRole]);

  const handleSessionInvalidated = useCallback(
    async (info: { code: string; message: string }) => {
      if (evictingRef.current) return;
      evictingRef.current = true;
      try {
        rivoSocket.disconnect();
        clearActiveSessionState();

        // Tear down any active voice room / match UI locally
        for (const cleanup of Array.from(evictionCleanupsRef.current)) {
          try {
            await cleanup();
          } catch {
            // Non-blocking
          }
        }

        bootstrappedUidRef.current = null;
        setRivoUser(null);
        setWallet(null);
        setAdminRole(null);
        setCurrentSession(null);
        setNeedsProfileSetup(false);
        setSessionReplacedNotice(info.message || SESSION_REPLACED_MESSAGE);

        if (auth?.currentUser) {
          try {
            await signOut(auth);
          } catch {
            // Ignore secondary sign-out errors
          }
        }
      } finally {
        evictingRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    setSessionInvalidatedHandler((info) => {
      void handleSessionInvalidated(info);
    });
    return () => {
      setSessionInvalidatedHandler(null);
    };
  }, [handleSessionInvalidated]);

  const syncFirestoreProfile = useCallback(async (user: RivoUserRecord, fbUser: FirebaseUser) => {
    if (!FIREBASE_RUNTIME_STATUS.ok || !db) return;
    const publicRef = doc(db, 'users', user.uid);
    const privateRef = doc(db, 'users', user.uid, 'private', 'account');

    try {
      const existingSnap = await getDoc(publicRef);
      if (!existingSnap.exists()) {
        await setDoc(publicRef, {
          uid: user.uid,
          rivoId: user.rivoId,
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          coverImageUrl: user.coverImageUrl || '',
          bio: user.bio || '',
          frameId: user.frameId || 'default',
          nameColor: user.nameColor || '#FFFFFF',
          backgroundId: user.backgroundId || 'obsidian',
          entranceEffectId: user.entranceEffectId || 'none',
          coins: 0,
          vipLevel: 0,
          charmPoints: 0,
          charmReceived: 0,
          userLevel: 1,
          followersCount: 0,
          followingCount: 0,
          giftsReceivedCount: 0,
          isOnline: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(publicRef, {
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          coverImageUrl: user.coverImageUrl || '',
          bio: user.bio || '',
          frameId: user.frameId || 'default',
          nameColor: user.nameColor || '#FFFFFF',
          backgroundId: user.backgroundId || 'obsidian',
          entranceEffectId: user.entranceEffectId || 'none',
          isOnline: true,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      } catch {
        // Logged by handleFirestoreError
      }
    }

    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email: fbUser.email || user.email,
          emailVerified: fbUser.emailVerified,
          language: 'en-IN',
          privacyOnlineVisible: true,
          privacyAllowMessages: true,
          audioNoiseSuppression: true,
          notifyGifts: true,
          notifyMessages: true,
          blockedUserIds: [],
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/private/account`);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  }, []);

  const applyUserUpdate = useCallback(
    async (user: RivoUserRecord) => {
      setRivoUser(user);
      if (auth?.currentUser) {
        await syncFirestoreProfile(user, auth.currentUser);
      }
    },
    [syncFirestoreProfile]
  );

  /**
   * Registers this browser/device as the single active session on the server.
   * Multiple tabs in the same browser share the signed deviceToken and reuse the same sessionId.
   */
  const establishDeviceSession = useCallback(async (): Promise<boolean> => {
    const fbUser = auth?.currentUser;
    if (!isGoogleSignedInUser(fbUser)) return false;
    try {
      const reg = await apiRequest<{
        ok: boolean;
        sessionId: string;
        deviceToken: string;
        session: CurrentSessionSummary | null;
      }>('/api/auth/session/register', {
        method: 'POST',
        body: { deviceToken: getStoredDeviceToken() || undefined },
        skipSessionInvalidation: true,
        retries: 0,
      });
      setStoredDeviceToken(reg.deviceToken);
      setActiveSessionId(reg.sessionId, true, reg.deviceToken);
      setCurrentSession(reg.session || null);
      setSessionReplacedNotice(null);
      setAuthError(null);
      setServerReachable(true);
      return true;
    } catch (err: any) {
      const apiErr = err as RivoApiError;
      const status = typeof apiErr?.status === 'number' ? apiErr.status : 0;
      if (status === 409 && apiErr?.data?.code === 'SESSION_ACTIVE_ELSEWHERE') {
        rivoSocket.disconnect();
        clearActiveSessionState();
        bootstrappedUidRef.current = null;
        setRivoUser(null);
        setWallet(null);
        setAdminRole(null);
        setCurrentSession(null);
        const msg = formatSignInHttpError(409, apiErr?.data);
        setAuthError(msg);
        setSyncError(msg);
        try {
          if (auth) await signOut(auth);
        } catch {
          // ignore
        }
        return false;
      }
      logDebugError({
        channel: apiErr?.isEndpointMissing ? 'api' : 'auth',
        screen: 'Sign-In · Session',
        url: '/api/auth/session/register',
        method: 'POST',
        status: apiErr?.status ?? null,
        responseBody: apiErr?.responseBody,
        message: apiErr?.message || 'Unable to establish RIVO session.',
      });
      const isUnreachable =
        status === 0 ||
        status === 404 ||
        status === 405 ||
        status >= 500 ||
        Boolean(apiErr?.isEndpointMissing);
      if (isUnreachable) {
        setServerReachable(false);
        setSyncError(SERVER_UNREACHABLE_SIGNIN_MESSAGE);
      } else {
        const friendlyMsg = formatSignInHttpError(status, apiErr?.data);
        setSyncError(friendlyMsg);
        if (userInitiatedSignInRef.current && apiErr?.channel === 'auth') {
          setAuthError(friendlyMsg);
        }
      }
      return false;
    }
  }, []);

  const refreshAccount = useCallback(async () => {
    const fbUser = auth?.currentUser;
    if (!isGoogleSignedInUser(fbUser) || !fbUser) return;
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }
    const task = (async () => {
      try {
        setSyncError(null);
        if (!getActiveSessionId()) {
          const established = await establishDeviceSession();
          if (!established) return;
        }
        const data = await apiRequest<{
          user: RivoUserRecord;
          wallet: WalletRecord;
          adminRole: AdminRole | null;
        }>('/api/auth/sync', {
          method: 'POST',
          body: { username: fbUser.displayName || undefined },
        });
        setRivoUser(data.user);
        setWallet(data.wallet);
        setAdminRole(data.adminRole);
        setAuthError(null);
        setServerReachable(true);
        userInitiatedSignInRef.current = false;
        if (
          data.user.bio === 'New to RIVO. Connect. Play. Belong.' &&
          !localStorage.getItem(`rivo_onboarded_${data.user.uid}`)
        ) {
          setNeedsProfileSetup(true);
        }
        await syncFirestoreProfile(data.user, fbUser);
      } catch (err: any) {
        const apiErr = err as RivoApiError;
        const status = typeof apiErr?.status === 'number' ? apiErr.status : 0;
        if (
          status === 401 &&
          (apiErr?.data?.code === 'SESSION_REPLACED' || apiErr?.data?.code === 'SESSION_EXPIRED')
        ) {
          return;
        }
        logDebugError({
          channel: apiErr?.isEndpointMissing ? 'api' : 'auth',
          screen: 'Sign-In · Sync',
          url: '/api/auth/sync',
          method: 'POST',
          status: apiErr?.status ?? null,
          responseBody: apiErr?.responseBody,
          message: apiErr?.message || 'Unable to synchronize RIVO account.',
        });
        const isUnreachable =
          status === 0 ||
          status === 404 ||
          status === 405 ||
          status >= 500 ||
          Boolean(apiErr?.isEndpointMissing);
        if (isUnreachable) {
          setServerReachable(false);
          setSyncError(SERVER_UNREACHABLE_SIGNIN_MESSAGE);
        } else {
          const friendlyMsg = formatSignInHttpError(status, apiErr?.data);
          setSyncError(friendlyMsg);
          if (userInitiatedSignInRef.current && apiErr?.channel === 'auth') {
            setAuthError(friendlyMsg);
          }
        }
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = task;
    return task;
  }, [establishDeviceSession, syncFirestoreProfile]);

  /**
   * Bootstraps session + wallet exactly ONCE for a signed-in verified Firebase user.
   */
  const bootstrapSignedInUserOnce = useCallback(
    async (fbUser: FirebaseUser) => {
      if (bootstrappedUidRef.current === fbUser.uid && getActiveSessionId()) {
        return;
      }
      if (bootstrapInFlightRef.current) {
        return bootstrapInFlightRef.current;
      }
      const run = (async () => {
        const established = await establishDeviceSession();
        if (!established) {
          bootstrappedUidRef.current = null;
          return;
        }
        bootstrappedUidRef.current = fbUser.uid;
        rivoSocket.connect();
        await refreshAccount();
      })().finally(() => {
        bootstrapInFlightRef.current = null;
      });
      bootstrapInFlightRef.current = run;
      return run;
    },
    [establishDeviceSession, refreshAccount]
  );

  const retryServerHealth = useCallback(async (): Promise<boolean> => {
    setCheckingServer(true);
    try {
      const result = await checkServerHealth();
      setServerReachable(result.ok);
      if (result.ok) {
        setAuthError(null);
        setSyncError(null);
        const currentFbUser = auth?.currentUser;
        if (currentFbUser && isGoogleSignedInUser(currentFbUser) && !bootstrappedUidRef.current) {
          void bootstrapSignedInUserOnce(currentFbUser);
        }
      }
      return result.ok;
    } finally {
      setCheckingServer(false);
    }
  }, [bootstrapSignedInUserOnce]);

  // Startup GET /api/health check (and automatic retry when network returns)
  useEffect(() => {
    void retryServerHealth();
    if (typeof window === 'undefined') return;
    const onOnline = () => {
      void retryServerHealth();
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, [retryServerHealth]);

  const refreshCurrentSession = useCallback(async (): Promise<CurrentSessionSummary | null> => {
    if (!auth?.currentUser || !getActiveSessionId()) return null;
    try {
      const res = await apiRequest<{ session: CurrentSessionSummary | null }>(
        '/api/auth/session/current'
      );
      setCurrentSession(res.session || null);
      return res.session || null;
    } catch {
      return currentSession;
    }
  }, [currentSession]);

  const signOutOtherDevices = useCallback(async (): Promise<CurrentSessionSummary | null> => {
    const res = await apiRequest<{
      ok: boolean;
      sessionId: string;
      deviceToken: string;
      session: CurrentSessionSummary | null;
    }>('/api/auth/session/sign-out-others', {
      method: 'POST',
      body: { deviceToken: getStoredDeviceToken() || undefined },
    });
    setStoredDeviceToken(res.deviceToken);
    setActiveSessionId(res.sessionId, true, res.deviceToken);
    rivoSocket.resyncSessionAuth();
    setCurrentSession(res.session || null);
    return res.session || null;
  }, []);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'user:level_up' && msg.levelUp?.uid) {
        setRivoUser((prev) => {
          if (!prev || prev.uid !== msg.levelUp.uid) return prev;
          const nextPts =
            typeof msg.levelUp.totalPoints === 'number'
              ? msg.levelUp.totalPoints
              : prev.levelPoints;
          return {
            ...prev,
            userLevel: Math.max(1, Number(msg.levelUp.newLevel) || prev.userLevel),
            levelPoints: nextPts,
            userLevelPoints: nextPts,
          };
        });
      } else if (msg.type === 'profile:gift_updated') {
        setRivoUser((prev) => {
          if (!prev) return prev;
          if (msg.senderUid === prev.uid) {
            const nextPts =
              typeof msg.senderLevelPoints === 'number'
                ? msg.senderLevelPoints
                : typeof msg.senderUserLevelPoints === 'number'
                  ? msg.senderUserLevelPoints
                  : prev.levelPoints;
            return {
              ...prev,
              userLevel:
                typeof msg.senderUserLevel === 'number'
                  ? Math.max(1, msg.senderUserLevel)
                  : prev.userLevel,
              levelPoints: nextPts,
              userLevelPoints: nextPts,
            };
          }
          if (msg.receiverUid === prev.uid && typeof msg.receiverCharmReceived === 'number') {
            return {
              ...prev,
              charmPoints: msg.receiverCharmReceived,
              charmReceived: msg.receiverCharmReceived,
              charmLevel:
                typeof msg.receiverCharmLevel === 'number'
                  ? Math.max(1, msg.receiverCharmLevel)
                  : prev.charmLevel,
              charmTier: msg.receiverCharmTier || prev.charmTier,
            };
          }
          return prev;
        });
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!FIREBASE_RUNTIME_STATUS.ok || !auth) {
      setAuthReady(true);
      return;
    }
    let active = true;
    const redirectCheck = getRedirectResult(auth)
      .then((res) => {
        if (res?.user && typeof window !== 'undefined') {
          const returnPath = consumeGoogleRedirectReturnPath();
          const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (returnPath && returnPath.startsWith('/') && returnPath !== currentPath) {
            try {
              window.history.replaceState(null, '', returnPath);
            } catch {
              // ignore
            }
          }
        }
        return res;
      })
      .catch((err) => {
        if (active) {
          setAuthError(formatFirebaseAuthError(err, 'google'));
        }
        return null;
      });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      await redirectCheck;
      if (!active) return;

      // Enforce Google-only sign-in: sign out any legacy non-Google session cleanly
      if (fbUser && !isGoogleSignedInUser(fbUser)) {
        bootstrappedUidRef.current = null;
        rivoSocket.disconnect();
        clearActiveSessionState();
        setFirebaseUser(null);
        setRivoUser(null);
        setWallet(null);
        setAdminRole(null);
        setCurrentSession(null);
        setNeedsProfileSetup(false);
        setSyncError(null);
        setAuthError('Please continue with Google to sign in to RIVO.');
        try {
          await signOut(auth);
        } catch {
          // ignore
        }
        if (active) {
          setAuthReady(true);
        }
        return;
      }

      setFirebaseUser(fbUser);
      if (fbUser && isGoogleSignedInUser(fbUser)) {
        await bootstrapSignedInUserOnce(fbUser);
      } else {
        bootstrappedUidRef.current = null;
        rivoSocket.disconnect();
        clearActiveSessionState();
        setRivoUser(null);
        setWallet(null);
        setAdminRole(null);
        setCurrentSession(null);
        setNeedsProfileSetup(false);
        setSyncError(null);
      }
      if (active) {
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [bootstrapSignedInUserOnce]);

  const completeProfileSetup = useCallback(
    async (username: string, bio: string) => {
      const data = await apiRequest<{ user: RivoUserRecord }>('/api/profile', {
        method: 'PATCH',
        body: { username, bio },
      });
      setRivoUser(data.user);
      localStorage.setItem(`rivo_onboarded_${data.user.uid}`, '1');
      setNeedsProfileSetup(false);
      if (auth.currentUser) {
        await syncFirestoreProfile(data.user, auth.currentUser);
      }
    },
    [syncFirestoreProfile]
  );

  const deleteAccount = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      throw new Error('You must be signed in to delete your account.');
    }
    const uid = fbUser.uid;

    // 1. Delete backend RIVO account data permanently
    await apiRequest('/api/account', {
      method: 'DELETE',
      body: { confirm: 'DELETE' },
    });

    // 2. Clean up Firestore profile documents
    try {
      await deleteDoc(doc(db, 'users', uid, 'private', 'account'));
    } catch {
      // Ignore if private doc does not exist
    }
    try {
      await deleteDoc(doc(db, 'users', uid));
    } catch {
      // Ignore if public doc does not exist
    }

    // 3. Delete Firebase Auth identity (attempt Google re-auth if recent login is required)
    bootstrappedUidRef.current = null;
    rivoSocket.disconnect();
    clearActiveSessionState();
    try {
      await deleteUser(fbUser);
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        try {
          await reauthenticateWithGoogle(fbUser);
          await deleteUser(fbUser);
        } catch {
          await signOut(auth).catch(() => {});
        }
      } else {
        await signOut(auth).catch(() => {});
      }
    }

    setRivoUser(null);
    setWallet(null);
    setAdminRole(null);
    setCurrentSession(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (auth?.currentUser && getActiveSessionId()) {
        await apiRequest('/api/auth/session/logout', {
          method: 'POST',
          skipSessionInvalidation: true,
          retries: 0,
        });
      }
    } catch {
      // Best-effort server logout
    }
    bootstrappedUidRef.current = null;
    rivoSocket.disconnect();
    clearActiveSessionState();
    if (auth) {
      await signOut(auth);
    }
    setRivoUser(null);
    setWallet(null);
    setAdminRole(null);
    setCurrentSession(null);
    setAuthError(null);
    setSyncError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        rivoUser,
        wallet,
        adminRole,
        authError,
        clearAuthError,
        markSignInAttempted,
        serverReachable,
        checkingServer,
        retryServerHealth,
        syncError,
        needsProfileSetup,
        sessionReplacedNotice,
        clearSessionReplacedNotice,
        currentSession,
        refreshCurrentSession,
        signOutOtherDevices,
        registerEvictionCleanup,
        completeProfileSetup,
        applyUserUpdate,
        refreshAccount,
        deleteAccount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
