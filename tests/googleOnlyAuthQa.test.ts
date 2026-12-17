import assert from 'assert';
import fs from 'fs';
import path from 'path';

process.env.RIVO_SERVERLESS = '1';
process.env.RIVO_NO_LISTEN = '1';

import { ensureUserRecord, getStore, persistStore } from '../server/store.ts';
import {
  clearUserSessionOnLogout,
  registerUserSession,
  rotateSessionSignOutOthers,
  validateActiveSession,
} from '../server/sessionService.ts';
import {
  formatFirebaseAuthError,
  isGoogleSignedInUser,
} from '../src/lib/firebase.ts';
import {
  clearDebugErrors,
  getDebugErrors,
  setDebugAdminAccess,
} from '../src/lib/debugLog.ts';

async function run() {
  const store = getStore();
  const createdUids: string[] = [];

  try {
    // 1. FIRST SIGN-IN: new Google user gets a unique RV-xxxxxx and is keyed by Google UID & verified email
    const firstUid = 'qa_google_first_uid';
    createdUids.push(firstUid);
    const firstUser = ensureUserRecord({
      uid: firstUid,
      email: 'new.rivo.member@gmail.com',
      emailVerified: true,
      username: 'New Google User',
      avatarUrl: 'https://lh3.googleusercontent.com/a/example',
      googleUserId: '108888888888888888881',
    });
    assert(/^RV-\d+$/.test(firstUser.rivoId), `Expected RV-xxxxxx ID, got ${firstUser.rivoId}`);
    assert.strictEqual(firstUser.authProvider, 'google.com');
    assert.strictEqual(firstUser.googleUserId, '108888888888888888881');
    assert.strictEqual(store.users[firstUid]?.rivoId, firstUser.rivoId);
    assert(store.wallets[firstUid], 'Wallet must be created for new Google user');
    console.log('PASS 1: First Google sign-in assigns unique RIVO ID:', firstUser.rivoId);

    // 2. REPEAT SIGN-IN: returns the exact same account & RV-xxxxxx without duplicating
    const repeatUser = ensureUserRecord({
      uid: firstUid,
      email: 'new.rivo.member@gmail.com',
      emailVerified: true,
      username: 'Changed Display Name Ignored On Existing',
      avatarUrl: '',
      googleUserId: '108888888888888888881',
    });
    assert.strictEqual(repeatUser.uid, firstUid);
    assert.strictEqual(repeatUser.rivoId, firstUser.rivoId);
    assert.strictEqual(repeatUser.username, 'New Google User');
    console.log('PASS 2: Repeat Google sign-in preserves account & RIVO ID');

    // 3. EXISTING VERIFIED EMAIL AUTO-LINKING: preserves RIVO ID, coins, VIP, charm, frames, and removes duplicate UID
    const legacyUid = 'qa_legacy_email_uid';
    const linkedGoogleUid = 'qa_linked_google_uid';
    createdUids.push(legacyUid, linkedGoogleUid);
    const legacyEmail = 'legacy.member@gmail.com';
    const legacyUser = ensureUserRecord({
      uid: legacyUid,
      email: legacyEmail,
      emailVerified: true,
      username: 'Legacy Star',
      avatarUrl: '',
    });
    legacyUser.vipLevel = 5;
    legacyUser.charmPoints = 4200;
    store.wallets[legacyUid].balance = 9500;
    store.userOwnedFrames[legacyUid] = [
      {
        frameId: 'vip_frame_5',
        acquiredAt: new Date().toISOString(),
        expiresAt: null,
        source: 'VIP',
      } as any,
    ];
    const originalRivoId = legacyUser.rivoId;

    const linkedUser = ensureUserRecord({
      uid: linkedGoogleUid,
      email: 'LEGACY.MEMBER@GMAIL.COM',
      emailVerified: true,
      username: 'Google Display Name',
      avatarUrl: 'https://lh3.googleusercontent.com/a/linked',
      googleUserId: '109999999999999999999',
    });

    assert.strictEqual(linkedUser.uid, linkedGoogleUid);
    assert.strictEqual(linkedUser.rivoId, originalRivoId, 'Linked account must preserve existing RV-xxxxxx');
    assert.strictEqual(linkedUser.vipLevel, 5);
    assert.strictEqual(linkedUser.charmPoints, 4200);
    assert.strictEqual(linkedUser.googleUserId, '109999999999999999999');
    assert.strictEqual(store.users[legacyUid], undefined, 'Legacy UID must not remain as a duplicate');
    assert.strictEqual(store.wallets[legacyUid], undefined, 'Legacy wallet key must be migrated');
    assert.strictEqual(store.wallets[linkedGoogleUid]?.balance, 9500, 'Coin balance must be preserved');
    assert.strictEqual(
      store.userOwnedFrames[linkedGoogleUid]?.[0]?.frameId,
      'vip_frame_5',
      'Owned frames must be preserved'
    );
    assert(linkedUser.linkedLegacyUids?.includes(legacyUid));
    console.log('PASS 3: Existing verified email automatically linked to Google account with all data preserved');

    // 4. SINGLE DEVICE (LATEST LOGIN WINS) + REFRESH REUSE + SIGN OUT OF OTHER DEVICES
    const phone = registerUserSession({
      uid: firstUid,
      email: firstUser.email,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      ip: '127.0.0.1',
      headers: {},
    });
    // Refresh on same phone with stored deviceToken reuses same session
    const phoneRefresh = registerUserSession({
      uid: firstUid,
      email: firstUser.email,
      signedDeviceToken: phone.signedDeviceToken,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      ip: '127.0.0.1',
      headers: {},
    });
    assert.strictEqual(phoneRefresh.reusedSameDevice, true);
    assert.strictEqual(phoneRefresh.session.activeSessionId, phone.session.activeSessionId);

    // Sign-in on second device (laptop) immediately kicks phone
    const laptop = registerUserSession({
      uid: firstUid,
      email: firstUser.email,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36',
      ip: '127.0.0.1',
      headers: {},
    });
    assert.strictEqual(laptop.displacedSessionId, phone.session.activeSessionId);
    const phoneValidation = validateActiveSession({
      uid: firstUid,
      sessionId: phone.session.activeSessionId,
    });
    assert.strictEqual(phoneValidation.ok, false);
    assert.strictEqual(phoneValidation.code, 'SESSION_REPLACED');
    assert.strictEqual(
      validateActiveSession({ uid: firstUid, sessionId: laptop.session.activeSessionId }).ok,
      true
    );

    // "Sign out of other devices" rotates session and invalidates old session ID
    const rotated = rotateSessionSignOutOthers({
      uid: firstUid,
      email: firstUser.email,
      signedDeviceToken: laptop.signedDeviceToken,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36',
      ip: '127.0.0.1',
      headers: {},
      reason: 'SIGN_OUT_OTHERS',
    });
    assert.notStrictEqual(rotated.session.activeSessionId, laptop.session.activeSessionId);
    assert.strictEqual(
      validateActiveSession({ uid: firstUid, sessionId: laptop.session.activeSessionId }).ok,
      false
    );
    assert.strictEqual(
      validateActiveSession({ uid: firstUid, sessionId: rotated.session.activeSessionId }).ok,
      true
    );

    // Logout clears session
    clearUserSessionOnLogout({
      uid: firstUid,
      email: firstUser.email,
      sessionId: rotated.session.activeSessionId,
    });
    assert.strictEqual(store.userSessions?.[firstUid], undefined);
    console.log('PASS 4: Single-device latest-login-wins, same-device refresh reuse, Sign out of other devices & logout verified');

    // 5. ERROR HANDLING: friendly sign-in messages only; raw Firebase codes go to Debug log
    setDebugAdminAccess(true);
    clearDebugErrors();
    const firebaseErrorCodes = [
      'auth/popup-closed-by-user',
      'auth/popup-blocked',
      'auth/network-request-failed',
      'auth/unauthorized-domain',
    ];
    for (const code of firebaseErrorCodes) {
      const msg = formatFirebaseAuthError({ code, message: `Firebase: Error (${code}).` });
      assert(!msg.includes('auth/'), `Raw Firebase code leaked for ${code}: ${msg}`);
      assert(msg.length > 15, `Friendly message too short for ${code}`);
    }
    const debugLogs = getDebugErrors();
    for (const code of firebaseErrorCodes) {
      assert(
        debugLogs.some((entry) => entry.message.includes(code)),
        `Expected raw code ${code} to be logged in Debug log`
      );
    }
    console.log('PASS 5: Closed popup, blocked popup, network error & unauthorized domain mapped cleanly + logged to Debug log');

    // 6. GOOGLE-ONLY PROVIDER CHECK helper
    assert.strictEqual(
      isGoogleSignedInUser({
        email: 'ok@gmail.com',
        emailVerified: true,
        providerData: [{ providerId: 'google.com' }],
      } as any),
      true
    );
    assert.strictEqual(
      isGoogleSignedInUser({
        email: 'legacy@gmail.com',
        emailVerified: true,
        providerData: [{ providerId: 'password' }],
      } as any),
      false
    );
    console.log('PASS 6: Google-only provider guard rejects non-Google Firebase sessions');

    // 7. STATIC UI & ROUTE AUDIT: Sign-in screen, Me tab, Security Center, Mobile/PWA redirect fallback
    const authFlowSrc = fs.readFileSync(path.resolve('src/components/AuthFlow.tsx'), 'utf8');
    assert(authFlowSrc.includes('Continue with Google'));
    assert(authFlowSrc.includes('16+'));
    assert(authFlowSrc.includes('Privacy Policy'));
    assert(authFlowSrc.includes('Terms of Service'));
    assert(authFlowSrc.includes('16+ Content &amp; Safety'));
    assert(!/type="password"/i.test(authFlowSrc), 'AuthFlow must not render any password field');
    assert(!/Sign in with Email/i.test(authFlowSrc), 'AuthFlow must not contain Sign in with Email');
    assert(!/Create verified account/i.test(authFlowSrc), 'AuthFlow must not contain Create verified account');
    assert(!/Forgot password/i.test(authFlowSrc), 'AuthFlow must not contain Forgot password');

    const meHubSrc = fs.readFileSync(path.resolve('src/components/MeHubSections.tsx'), 'utf8');
    const securityCenterSrc = meHubSrc.slice(meHubSrc.indexOf('export function SecurityCenterScreen'));
    assert(!/Change Password/i.test(meHubSrc), 'Me tab & Security Center must not contain Change Password');
    assert(!/type="password"/i.test(securityCenterSrc), 'SecurityCenterScreen must not contain any password input');
    assert(meHubSrc.includes('Sign out of other devices'), 'Me tab & Security Center must expose Sign out of other devices');
    assert(meHubSrc.includes('Delete account'), 'Me tab & Security Center must expose Delete account');

    const firebaseSrc = fs.readFileSync(path.resolve('src/lib/firebase.ts'), 'utf8');
    assert(firebaseSrc.includes('signInWithRedirect'), 'Mobile/PWA redirect fallback must be present');
    assert(firebaseSrc.includes('isMobileOrStandalonePwa'), 'Mobile/PWA detection must be present');
    assert(!firebaseSrc.includes('signInWithEmailAndPassword'), 'Email/password auth must be removed from firebase.ts');
    assert(!firebaseSrc.includes('createUserWithEmailAndPassword'), 'Email/password registration must be removed from firebase.ts');

    console.log('PASS 7: Sign-in screen, Me tab, Security Center & mobile/PWA redirect audit verified');
    console.log('ALL 7 GOOGLE-ONLY AUTH QA SUITES PASSED!');
  } finally {
    for (const uid of createdUids) {
      delete store.users[uid];
      delete store.wallets[uid];
      delete store.userOwnedFrames[uid];
      if (store.userSessions) delete store.userSessions[uid];
    }
    persistStore();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('GOOGLE-ONLY AUTH QA FAILED:', err);
    process.exit(1);
  });
