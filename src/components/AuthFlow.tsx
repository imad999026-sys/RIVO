import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Gamepad2,
  Mic,
  RefreshCw,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  formatFirebaseAuthError,
  signInWithGoogleSmart,
} from '../lib/firebase';
import { RIVO_ASSETS, RivoImage, RivoLogo } from './RivoBrand';
import { LegalAndSafetyModal, type LegalDocKind } from './LegalAndSafetyScreens';
import { useAuth } from '../context/AuthContext';
import {
  formatSignInHttpError,
  SERVER_UNREACHABLE_SIGNIN_MESSAGE,
} from '../lib/api';
import { logDebugError } from '../lib/debugLog';

type AuthView = 'SIGN_IN' | 'PROFILE_SETUP';

const ONBOARDING_SLIDES = [
  {
    icon: Mic,
    title: 'Real-Time Spatial Voice Lounges',
    desc: 'Host 10-seat Normal or permanent Advanced voice lounges with real-time WebRTC audio, level-scaled roles, and synchronized social bonds.',
  },
  {
    icon: Gamepad2,
    title: 'Server-Validated Multiplayer Arena',
    desc: 'Play real Carrom, UNO, 8 Ball Pool, and Who Is Spy with live matchmaking, private room codes, and persistent match history.',
  },
  {
    icon: Sparkles,
    title: 'Real Gifting, Charm Levels & VIP 1–15',
    desc: 'Send luxury animated gifts, climb gradual Charm Levels 1–100, unlock VIP 1–15 room entrances, and purchase coins via Google Play Billing.',
  },
];

export function AuthFlow() {
  const {
    firebaseUser,
    rivoUser,
    needsProfileSetup,
    completeProfileSetup,
    authError,
    clearAuthError,
    markSignInAttempted,
    serverReachable,
    checkingServer,
    retryServerHealth,
  } = useAuth();

  const [slideIdx, setSlideIdx] = useState(0);
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

  const effectiveView: AuthView =
    firebaseUser && needsProfileSetup && rivoUser ? 'PROFILE_SETUP' : 'SIGN_IN';

  const handleGoogleSignIn = async () => {
    if (!serverReachable) {
      return;
    }
    setBusy(true);
    setError(null);
    clearAuthError();
    markSignInAttempted();
    let redirected = false;
    try {
      const result = await signInWithGoogleSmart();
      redirected = result.redirected;
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'google'));
    } finally {
      if (!redirected) {
        setBusy(false);
      }
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = (username || rivoUser?.username || '').trim();
    if (cleanName.length < 2) {
      setError('Choose a username of at least 2 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    clearAuthError();
    try {
      await completeProfileSetup(cleanName, bio.trim() || 'Connected on RIVO.');
    } catch (err: any) {
      if (
        err?.isNotFound ||
        err?.status === 404 ||
        err?.status === 405 ||
        err?.isEndpointMissing
      ) {
        logDebugError({
          channel: err?.channel || 'api',
          screen: 'AuthFlow · ProfileSetup',
          status: err?.status,
          responseBody: err?.responseBody,
          message: err?.message || 'Profile setup endpoint unavailable',
          stack: err?.stack,
        });
        setError(SERVER_UNREACHABLE_SIGNIN_MESSAGE);
      } else {
        setError(formatSignInHttpError(err?.status ?? 400, err?.data, err?.message));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070A10] text-white grid lg:grid-cols-12">
      {/* Left Luxury Editorial Showcase */}
      <div className="relative lg:col-span-7 min-h-[300px] lg:min-h-screen overflow-hidden border-b lg:border-b-0 lg:border-r border-[#24364A]">
        <RivoImage
          src={RIVO_ASSETS.heroStage}
          alt="RIVO Acoustic Voice Lounge"
          className="absolute inset-0 w-full h-full object-cover opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070A10] via-[#070A10]/60 to-[#070A10]/30" />
        <div className="relative z-10 h-full flex flex-col justify-between p-6 sm:p-10 lg:p-14">
          <div className="flex items-center justify-between">
            <RivoLogo size="lg" />
            <span className="text-xs font-mono-num tracking-[0.22em] text-[#C7D0DA]">
              CONNECT. PLAY. BELONG.
            </span>
          </div>

          <div className="max-w-xl space-y-6 mt-12 lg:mt-0">
            <motion.div
              key={slideIdx}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="space-y-3"
            >
              <p className="text-xs font-medium tracking-wider text-[#38B6FF]">
                0{slideIdx + 1} / 03 · RIVO Experience
              </p>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-white">
                {ONBOARDING_SLIDES[slideIdx].title}
              </h1>
              <p className="text-sm sm:text-base text-[#C7D0DA] leading-relaxed">
                {ONBOARDING_SLIDES[slideIdx].desc}
              </p>
            </motion.div>

            <div className="flex items-center gap-3 pt-2">
              {ONBOARDING_SLIDES.map((s, idx) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === slideIdx ? 'w-10 bg-[#087FFF]' : 'w-4 bg-[#24364A] hover:bg-[#91A1B5]'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Workspace (Google Sign-In Only) */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md space-y-6">
          {!serverReachable ? (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-3"
            >
              <span className="text-sm text-red-200">{SERVER_UNREACHABLE_SIGNIN_MESSAGE}</span>
              <button
                type="button"
                disabled={checkingServer}
                onClick={() => {
                  setError(null);
                  clearAuthError();
                  void retryServerHealth();
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingServer ? 'animate-spin' : ''}`} />
                <span>{checkingServer ? 'Retrying...' : 'Retry'}</span>
              </button>
            </div>
          ) : (
            (error || authError) && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200"
              >
                {error || authError}
              </div>
            )
          )}

          {effectiveView === 'SIGN_IN' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Welcome to RIVO</h2>
                <p className="text-sm text-[#91A1B5]">
                  Sign in with your Google account to enter voice rooms, multiplayer games, and your social identity.
                </p>
              </div>

              <button
                type="button"
                disabled={busy || !serverReachable}
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[50px] px-4 rounded-xl bg-white text-[#070A10] hover:bg-[#EAF1FA] font-semibold text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.51 5.51 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
                  />
                </svg>
                <span>{busy ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>
            </div>
          )}

          {effectiveView === 'PROFILE_SETUP' && rivoUser && (
            <form
              onSubmit={handleProfileSave}
              className="space-y-5 bg-[#111A28] border border-[#24364A] rounded-2xl p-6"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 flex items-center justify-center text-[#38B6FF]">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Complete Your RIVO Profile</h2>
                  <p className="text-xs font-mono-num text-[#38B6FF]">
                    Assigned ID · {rivoUser.rivoId}
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#C7D0DA] mb-1.5">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={username || rivoUser.username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#C7D0DA] mb-1.5">
                    Short Bio
                  </label>
                  <textarea
                    rows={3}
                    maxLength={240}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Music lounges, late-night Carrom, and chill conversations..."
                    className="w-full p-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF] resize-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl rivo-electric-gradient text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Enter RIVO'}
              </button>
            </form>
          )}

          {/* Mandatory 16+ Confirmation & Policy Links */}
          <div className="pt-4 border-t border-[#24364A]/70 text-center space-y-2">
            <p className="text-[11px] text-[#91A1B5]">
              By continuing, you confirm you are 16+ and agree to RIVO&apos;s community policies.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setLegalDoc('PRIVACY')}
                className="text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Privacy Policy
              </button>
              <span className="text-[#24364A]">•</span>
              <button
                type="button"
                onClick={() => setLegalDoc('TERMS')}
                className="text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Terms of Service
              </button>
              <span className="text-[#24364A]">•</span>
              <button
                type="button"
                onClick={() => setLegalDoc('AGE_SAFETY')}
                className="text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer"
              >
                16+ Content &amp; Safety
              </button>
            </div>
          </div>
        </div>
      </div>

      <LegalAndSafetyModal docKind={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
