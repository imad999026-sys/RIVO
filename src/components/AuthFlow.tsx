import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Gamepad2,
  Mic,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  formatFirebaseAuthError,
  signInWithGoogleSmart,
} from '../lib/firebase';
import { RivoLogo } from './RivoBrand';
import { LegalAndSafetyModal, type LegalDocKind } from './LegalAndSafetyScreens';
import { useAuth } from '../context/AuthContext';
import {
  formatSignInHttpError,
  SERVER_UNREACHABLE_SIGNIN_MESSAGE,
} from '../lib/api';
import { logDebugError } from '../lib/debugLog';

import slideVoiceLoungeImg from '../assets/images/rivo_login_voice_lounge_1797596665945.jpg';
import slideGamesArenaImg from '../assets/images/rivo_login_games_arena_1797596665859.jpg';
import slideVipGiftsImg from '../assets/images/rivo_login_vip_gifts_1797596668335.jpg';
import slideSocialBondsImg from '../assets/images/rivo_login_social_bonds_1797596669088.jpg';

type AuthView = 'SIGN_IN' | 'PROFILE_SETUP';

interface PromoSlide {
  id: string;
  category: string;
  title: string;
  desc: string;
  shortDesc: string;
  image: string;
  alt: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ONBOARDING_SLIDES: PromoSlide[] = [
  {
    id: 'voice-lounges',
    category: 'Live Voice Lounges',
    title: 'Crystal-Clear Spatial Voice Rooms',
    desc: 'Host 10-seat Normal rooms or permanent Advanced lounges with real-time audio, custom themes, and synchronized room roles.',
    shortDesc: 'Live voice rooms, real-time multiplayer games & luxury gifting.',
    image: slideVoiceLoungeImg,
    alt: 'RIVO spatial acoustic voice lounge interior',
    icon: Mic,
  },
  {
    id: 'games-arena',
    category: 'Multiplayer Arena',
    title: 'Real-Time Table & Party Games',
    desc: 'Challenge friends in Carrom, UNO, 8 Ball Pool, and Space Traitor with live matchmaking, private codes, and verified match records.',
    shortDesc: 'Play Pool, Carrom, Ludo, Chess, Fishing & Space Traitor live.',
    image: slideGamesArenaImg,
    alt: 'RIVO multiplayer tabletop carrom, pool, and card lounge',
    icon: Gamepad2,
  },
  {
    id: 'gifting-charm',
    category: 'Gifting & Charm Tiers',
    title: 'Luxury Gifts & Rising Charm Levels',
    desc: 'Send animated collectible gifts, climb Charm Levels 1 through 100, and unlock VIP 1–15 room entrances.',
    shortDesc: 'Send cinematic 3D gifts and unlock VIP room entrances.',
    image: slideVipGiftsImg,
    alt: 'RIVO crystal crown and golden lotus luxury gifts',
    icon: Crown,
  },
  {
    id: 'social-bonds',
    category: 'Social Community',
    title: 'Build Families & Lasting Circles',
    desc: 'Join thriving RIVO Families, celebrate BFF milestones, share moments, and stay connected across voice and play.',
    shortDesc: 'Build lasting friendships, Families, and BFF bonds.',
    image: slideSocialBondsImg,
    alt: 'RIVO twilight architectural pavilion for social gatherings',
    icon: Users,
  },
];

const AUTO_SLIDE_INTERVAL_MS = 5200;

function SlideMediaVisual({ slide }: { slide: PromoSlide }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const Icon = slide.icon;

  if (!slide.image || failedSrc === slide.image) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#10203A] via-[#0A1324] to-[#060911] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="w-14 h-14 rounded-2xl bg-[#087FFF]/15 border border-[#38B6FF]/30 flex items-center justify-center text-[#38B6FF]">
          <Icon className="w-7 h-7" />
        </div>
        <p className="text-sm font-medium text-[#C7D0DA]">{slide.category}</p>
      </div>
    );
  }

  return (
    <img
      src={slide.image}
      alt={slide.alt}
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailedSrc(slide.image)}
      className="w-full h-full object-cover object-center select-none"
    />
  );
}

function GoogleMark() {
  return (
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
  );
}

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
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isCompactHeight, setIsCompactHeight] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

  const effectiveView: AuthView =
    firebaseUser && needsProfileSetup && rivoUser ? 'PROFILE_SETUP' : 'SIGN_IN';

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  // Track short Android screens & soft keyboard resize so primary action stays visible without scrolling
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewportMetrics = () => {
      const vh = window.visualViewport?.height ?? window.innerHeight;
      setIsCompactHeight(vh < 700);
      setKeyboardOpen(vh < 540);
    };
    updateViewportMetrics();
    window.addEventListener('resize', updateViewportMetrics);
    window.visualViewport?.addEventListener('resize', updateViewportMetrics);
    return () => {
      window.removeEventListener('resize', updateViewportMetrics);
      window.visualViewport?.removeEventListener('resize', updateViewportMetrics);
    };
  }, []);

  useEffect(() => {
    if (carouselPaused || prefersReducedMotion || keyboardOpen) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
    }, AUTO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [carouselPaused, prefersReducedMotion, keyboardOpen]);

  const currentSlide = ONBOARDING_SLIDES[slideIdx] || ONBOARDING_SLIDES[0];

  const handlePrevSlide = () => {
    setSlideIdx((prev) => (prev - 1 + ONBOARDING_SLIDES.length) % ONBOARDING_SLIDES.length);
  };

  const handleNextSlide = () => {
    setSlideIdx((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
  };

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

  const alertContent = !serverReachable ? (
    <div
      role="alert"
      className="px-3.5 py-2.5 rounded-2xl bg-red-500/12 border border-red-500/35 flex items-center justify-between gap-2.5"
    >
      <span className="text-xs text-red-200 leading-snug min-w-0">
        {SERVER_UNREACHABLE_SIGNIN_MESSAGE}
      </span>
      <button
        type="button"
        disabled={checkingServer}
        onClick={() => {
          setError(null);
          clearAuthError();
          void retryServerHealth();
        }}
        className="shrink-0 min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${checkingServer ? 'animate-spin' : ''}`} />
        <span>{checkingServer ? 'Retrying' : 'Retry'}</span>
      </button>
    </div>
  ) : error || authError ? (
    <div
      role="alert"
      className="px-3.5 py-2.5 rounded-2xl bg-red-500/12 border border-red-500/35 text-xs text-red-200 leading-snug"
    >
      {error || authError}
    </div>
  ) : null;

  return (
    <div className="fixed inset-0 h-[100dvh] w-full overflow-hidden overscroll-none bg-[#060911] text-white select-none">
      {/* FULL-SCREEN AMBIENT RIVO BACKDROP (Zero extra vertical flow height on Android) */}
      <div className="absolute inset-0 lg:right-[41.666667%] overflow-hidden bg-[#060911]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentSlide.id}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 1.03 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 w-full h-full"
          >
            <SlideMediaVisual slide={currentSlide} />
          </motion.div>
        </AnimatePresence>

        {/* Measured Contrast Scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#060911]/80 via-[#060911]/35 to-[#060911] lg:from-[#060911]/45 lg:via-[#060911]/30 lg:to-[#060911]/92"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(8,127,255,0.22),transparent_58%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute inset-0 bg-gradient-to-r from-[#060911]/55 via-transparent to-[#060911]/75"
        />
      </div>

      {/* Desktop 12-Col / Mobile Full-Height Non-Scrolling Shell */}
      <div className="relative z-10 h-full w-full grid lg:grid-cols-12 overflow-hidden">
        {/* DESKTOP LEFT SHOWCASE (hidden on mobile; mobile uses full-bleed backdrop above) */}
        <section
          aria-label="RIVO Highlights"
          onMouseEnter={() => setCarouselPaused(true)}
          onMouseLeave={() => setCarouselPaused(false)}
          onFocusCapture={() => setCarouselPaused(true)}
          onBlurCapture={() => setCarouselPaused(false)}
          className="hidden lg:flex lg:col-span-7 flex-col justify-between p-10 xl:p-14 border-r border-white/10 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-6">
            <RivoLogo size="lg" />
            <span className="text-xs font-medium tracking-[0.18em] text-[#C7D0DA] whitespace-nowrap">
              Connect · Play · Belong
            </span>
          </div>

          <div className="max-w-xl space-y-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentSlide.id}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-3"
              >
                <p className="text-xs font-medium tracking-[0.06em] text-[#38B6FF]">
                  0{slideIdx + 1} / 0{ONBOARDING_SLIDES.length} · {currentSlide.category}
                </p>
                <h1 className="font-display text-4xl xl:text-5xl font-bold tracking-tight leading-[1.12] text-white [text-wrap:balance]">
                  {currentSlide.title}
                </h1>
                <p className="text-base text-[#C7D0DA] leading-relaxed max-w-lg">
                  {currentSlide.desc}
                </p>
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-between gap-6 pt-1">
              <div className="flex items-center gap-2" role="tablist" aria-label="Slide selector">
                {ONBOARDING_SLIDES.map((s, idx) => {
                  const active = idx === slideIdx;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`Show slide ${idx + 1}: ${s.title}`}
                      onClick={() => setSlideIdx(idx)}
                      className="min-h-[44px] px-1 flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] rounded-md"
                    >
                      <span
                        className={`relative block h-1.5 rounded-full overflow-hidden bg-white/25 transition-all ${
                          active ? 'w-11' : 'w-6 hover:bg-white/40'
                        }`}
                      >
                        <span
                          className="block h-full w-full rounded-full bg-gradient-to-r from-[#087FFF] to-[#38B6FF] origin-left transition-transform duration-300"
                          style={{ transform: active ? 'scaleX(1)' : 'scaleX(0)' }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrevSlide}
                  aria-label="Previous slide"
                  className="w-11 h-11 rounded-full bg-[#0B111C]/75 hover:bg-[#152133] border border-white/15 text-white inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextSlide}
                  aria-label="Next slide"
                  className="w-11 h-11 rounded-full bg-[#0B111C]/75 hover:bg-[#152133] border border-white/15 text-white inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* AUTHENTICATION COLUMN (Android non-scrolling flex column; Desktop centered card) */}
        <main className="lg:col-span-5 h-full w-full flex flex-col justify-between lg:justify-center lg:items-center overflow-hidden bg-transparent lg:bg-[#060911] lg:bg-[radial-gradient(ellipse_at_top_right,rgba(8,127,255,0.14),transparent_62%)] px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-8 lg:p-10">
          {/* Mobile Top Branding Bar */}
          {!keyboardOpen && (
            <header className="flex lg:hidden items-center justify-between gap-3 shrink-0 px-1">
              <RivoLogo size={isCompactHeight ? 'sm' : 'md'} />
              <span className="text-[11px] font-medium tracking-[0.14em] text-[#CBD5E1] whitespace-nowrap shrink-0">
                Connect · Play · Belong
              </span>
            </header>
          )}

          {/* Mobile Atmospheric Hero Space (compresses automatically on 640px phones & keyboard open) */}
          {effectiveView === 'SIGN_IN' && !keyboardOpen && (
            <div className="flex lg:hidden flex-1 min-h-2 flex-col justify-end px-1 pb-3 sm:pb-4 overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={currentSlide.id}
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
                  className="space-y-1 max-w-sm"
                >
                  <p className="text-[11px] font-medium tracking-[0.06em] text-[#38B6FF]">
                    0{slideIdx + 1} / 0{ONBOARDING_SLIDES.length} · {currentSlide.category}
                  </p>
                  <h1 className="font-display text-[22px] sm:text-[26px] font-bold tracking-tight leading-[1.16] text-white [text-wrap:balance] drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]">
                    {currentSlide.title}
                  </h1>
                  {!isCompactHeight && (
                    <p className="text-xs sm:text-[13px] text-[#E2E8F0]/90 leading-snug line-clamp-2 drop-shadow-[0_1px_8px_rgba(0,0,0,0.7)]">
                      {currentSlide.shortDesc}
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* Compact Mobile Slide Selector */}
              <div className="flex items-center gap-1.5 mt-1.5" role="tablist" aria-label="Mobile slide selector">
                {ONBOARDING_SLIDES.map((s, idx) => {
                  const active = idx === slideIdx;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`Show slide ${idx + 1}: ${s.title}`}
                      onClick={() => setSlideIdx(idx)}
                      className="min-h-[32px] px-0.5 flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] rounded"
                    >
                      <span
                        className={`block h-1 rounded-full transition-all ${
                          active
                            ? 'w-8 bg-gradient-to-r from-[#087FFF] to-[#38B6FF]'
                            : 'w-4 bg-white/30'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Profile Setup mobile spacer when keyboard closed */}
          {effectiveView === 'PROFILE_SETUP' && !keyboardOpen && (
            <div className="flex lg:hidden flex-1 min-h-2" />
          )}

          {/* Auth Card — Always completely inside the viewport with zero scroll */}
          <div className="w-full max-w-[440px] mx-auto shrink-0 rounded-[26px] bg-[#0B1220]/94 lg:bg-[#0D1523]/96 border border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.62)] p-5 sm:p-7 space-y-4 sm:space-y-5">
            {alertContent}

            {effectiveView === 'SIGN_IN' && (
              <div className="space-y-4 sm:space-y-5">
                <div className="space-y-1.5">
                  <p className="text-[11px] sm:text-xs font-medium tracking-[0.06em] text-[#38B6FF]">
                    Welcome to RIVO
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white leading-tight">
                    Sign In to Continue
                  </h2>
                  <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                    Use your Google account to enter live voice rooms, multiplayer games, and your synced wallet. New members register automatically.
                  </p>
                </div>

                <div className="space-y-2.5 sm:space-y-3">
                  <button
                    type="button"
                    disabled={busy || !serverReachable}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full min-h-[52px] h-[52px] px-5 rounded-2xl bg-white text-[#070A10] hover:bg-[#EDF4FC] active:scale-[0.985] font-semibold text-[15px] flex items-center justify-center gap-3 shadow-[0_12px_30px_rgba(8,127,255,0.22)] transition-all duration-150 cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220]"
                  >
                    <GoogleMark />
                    <span>{busy ? 'Connecting to Google...' : 'Continue with Google'}</span>
                  </button>

                  <div className="flex items-center justify-center gap-2 text-[11px] sm:text-xs text-[#94A3B8]">
                    <ShieldCheck className="w-4 h-4 text-[#38B6FF] shrink-0" aria-hidden="true" />
                    <span className="truncate">Verified Google sign-in · Secure cross-device sync</span>
                  </div>
                </div>
              </div>
            )}

            {effectiveView === 'PROFILE_SETUP' && rivoUser && (
              <form onSubmit={handleProfileSave} className="space-y-3.5 sm:space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 flex items-center justify-center text-[#38B6FF] shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-tight truncate">
                      Complete Your Profile
                    </h2>
                    <p className="text-[11px] font-mono-num tabular-nums text-[#38B6FF]">
                      Assigned ID · {rivoUser.rivoId}
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="rivo-setup-username"
                      className="block text-xs font-medium text-[#CBD5E1] mb-1"
                    >
                      Username
                    </label>
                    <input
                      id="rivo-setup-username"
                      type="text"
                      required
                      minLength={2}
                      maxLength={32}
                      value={username || rivoUser.username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Choose your display name"
                      className="w-full h-[46px] px-4 rounded-xl bg-[#060911] border border-[#24364A] text-[15px] text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF] focus:ring-2 focus:ring-[#087FFF]/25 transition-colors select-text"
                    />
                  </div>
                  {!keyboardOpen && (
                    <div>
                      <label
                        htmlFor="rivo-setup-bio"
                        className="block text-xs font-medium text-[#CBD5E1] mb-1"
                      >
                        Short Bio
                      </label>
                      <textarea
                        id="rivo-setup-bio"
                        rows={isCompactHeight ? 2 : 3}
                        maxLength={240}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        placeholder="Voice lounges, Carrom, and chill conversations..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#060911] border border-[#24364A] text-sm text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF] focus:ring-2 focus:ring-[#087FFF]/25 resize-none transition-colors select-text"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[48px] h-[48px] px-5 rounded-2xl rivo-electric-gradient text-white font-semibold text-[15px] shadow-[0_10px_28px_rgba(8,127,255,0.28)] hover:brightness-110 active:scale-[0.985] transition-all duration-150 cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF]"
                >
                  {busy ? 'Saving...' : 'Enter RIVO'}
                </button>
              </form>
            )}

            {/* Compact Mandatory 16+ Notice & Legal Links */}
            {!keyboardOpen && (
              <div className="pt-3 border-t border-white/10 text-center space-y-1.5">
                <p className="text-[11px] text-[#94A3B8] leading-snug">
                  By continuing, you confirm you are 16+ and accept RIVO policies.
                </p>
                <div className="flex items-center justify-center gap-x-2 gap-y-0.5 text-[11px] font-medium flex-wrap leading-tight">
                  <button
                    type="button"
                    onClick={() => setLegalDoc('PRIVACY')}
                    className="min-h-[26px] px-1 text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] rounded"
                  >
                    Privacy Policy
                  </button>
                  <span className="text-[#334155]" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setLegalDoc('TERMS')}
                    className="min-h-[26px] px-1 text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] rounded"
                  >
                    Terms of Service
                  </button>
                  <span className="text-[#334155]" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setLegalDoc('AGE_SAFETY')}
                    className="min-h-[26px] px-1 text-[#38B6FF] hover:text-white underline underline-offset-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B6FF] rounded"
                  >
                    16+ Content &amp; Safety
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      <LegalAndSafetyModal docKind={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
