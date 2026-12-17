/**
 * Web Audio API Gift Sound Engine (Tiered SFX, Mute Toggle, First-Tap Audio Unlock)
 *
 * Tiers:
 * - SMALL_FLOAT (< 100): soft crystalline chime
 * - MEDIUM_CENTER (100–999): rising warm shimmer arpeggio (or music-box celesta)
 * - LARGE_PARTICLES (1,000–9,999): rising shimmer + sparkling whoosh (or turbo sweep)
 * - FULLSCREEN_CINEMATIC / SERVER_EPIC (>= 10,000): deep cinematic sub-boom + harmonic sparkle chord + firework shimmer
 */

import type { GiftAnimationTier5, GiftSoundKey } from '../config/giftsConfig';
import { isGiftSoundMuted, setGiftSoundMuted } from './sound';

export { isGiftSoundMuted, setGiftSoundMuted };

let giftAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let listenersInstalled = false;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!giftAudioCtx) {
    giftAudioCtx = new Ctor();
  }
  if (giftAudioCtx.state === 'suspended') {
    void giftAudioCtx.resume().catch(() => {});
  }
  return giftAudioCtx;
}

/**
 * Unlocks Web Audio on the user's first tap/click/keydown so gift sounds play immediately.
 */
export function unlockGiftAudio(): void {
  if (typeof window === 'undefined') return;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (!audioUnlocked) {
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      audioUnlocked = true;
    } catch {
      // Ignore if still blocked prior to gesture
    }
  }
}

export function installGiftAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || listenersInstalled) return;
  listenersInstalled = true;
  const handler = () => {
    unlockGiftAudio();
    if (audioUnlocked) {
      window.removeEventListener('pointerdown', handler);
      window.removeEventListener('touchstart', handler);
      window.removeEventListener('keydown', handler);
    }
  };
  window.addEventListener('pointerdown', handler, { passive: true });
  window.addEventListener('touchstart', handler, { passive: true });
  window.addEventListener('keydown', handler, { passive: true });
}

function makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function playTieredGiftSfx(options: {
  tier: GiftAnimationTier5;
  sound?: GiftSoundKey | null;
  shortCombo?: boolean;
  customSoundUrl?: string | null;
}): void {
  if (isGiftSoundMuted()) return;

  if (options.customSoundUrl && typeof window !== 'undefined') {
    try {
      const audio = new Audio(options.customSoundUrl);
      audio.volume = options.shortCombo ? 0.36 : 0.5;
      void audio.play().catch(() => {
        playTieredGiftSfx({ ...options, customSoundUrl: null });
      });
      return;
    } catch {
      // Fall back to Web Audio synthesis
    }
  }

  const ctx = ensureAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const volScale = options.shortCombo ? 0.72 : 1;

  // Special Music Box celesta chime
  if (options.sound === 'music_box' && !options.shortCombo) {
    const notes = [1046.5, 1318.51, 1567.98, 1975.53, 1760, 1567.98, 2093];
    notes.forEach((freq, i) => {
      const t = now + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.exponentialRampToValueAtTime(0.044 * volScale, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.58);
    });
    return;
  }

  // Turbo jet/car sweep layered with shimmer for Neon Car & Ruby Jet
  if (options.sound === 'turbo' && options.tier !== 'SMALL_FLOAT') {
    const rev = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    rev.type = 'sawtooth';
    rev.frequency.setValueAtTime(110, now);
    rev.frequency.exponentialRampToValueAtTime(480, now + 0.45);
    rev.frequency.exponentialRampToValueAtTime(220, now + 0.85);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, now);
    lp.frequency.exponentialRampToValueAtTime(2200, now + 0.45);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.038 * volScale, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
    rev.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    rev.start(now);
    rev.stop(now + 1.1);
  }

  // Tier 1 (< 100): Soft delicate chime
  if (options.tier === 'SMALL_FLOAT') {
    const notes = [587.33, 880, 1174.66];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.036 * volScale, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
    return;
  }

  // Tier 2 (100–999) & Tier 3 (1,000–9,999): Rising shimmer arpeggio
  if (options.tier === 'MEDIUM_CENTER' || options.tier === 'LARGE_PARTICLES') {
    const isLarge = options.tier === 'LARGE_PARTICLES';
    const notes = isLarge
      ? [440, 554.37, 659.25, 880, 1108.73, 1318.51]
      : [440, 554.37, 659.25, 880];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.01, t + 0.32);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime((isLarge ? 0.044 : 0.038) * volScale, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (isLarge ? 0.72 : 0.52));
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + (isLarge ? 0.76 : 0.56));
    });
    if (isLarge) {
      const shimmer = ctx.createBufferSource();
      shimmer.buffer = makeNoiseBuffer(ctx, 0.55);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.frequency.exponentialRampToValueAtTime(3800, now + 0.5);
      bp.Q.setValueAtTime(2.6, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.exponentialRampToValueAtTime(0.025 * volScale, now + 0.12);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
      shimmer.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      shimmer.start(now);
    }
    return;
  }

  // Tier 4 & Tier 5 (>= 10,000): Deep sub-boom + golden harmonic sparkle + firework bursts
  const boom = ctx.createOscillator();
  const boomGain = ctx.createGain();
  boom.type = 'sine';
  boom.frequency.setValueAtTime(145, now);
  boom.frequency.exponentialRampToValueAtTime(42, now + 0.65);
  boomGain.gain.setValueAtTime(0.001, now);
  boomGain.gain.exponentialRampToValueAtTime(0.095 * volScale, now + 0.035);
  boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
  boom.connect(boomGain);
  boomGain.connect(ctx.destination);
  boom.start(now);
  boom.stop(now + 0.9);

  // Shimmering royal chord swell
  const chord =
    options.tier === 'SERVER_EPIC'
      ? [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5, 1318.51]
      : [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66];
  const sustain = options.shortCombo ? 1.15 : 2.3;
  chord.forEach((f, idx) => {
    const t = now + 0.08 + idx * 0.055;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f * 0.985, t);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.28);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.04 * volScale, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, t + sustain);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + sustain + 0.05);
  });

  // High crystalline firework crackle sparkles
  const burstOffsets = options.shortCombo ? [0.22] : [0.32, 0.95, 1.55];
  burstOffsets.forEach((offset) => {
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx, 0.36);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2800, now + offset);
    hp.Q.setValueAtTime(2.4, now + offset);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now + offset);
    ng.gain.exponentialRampToValueAtTime(0.036 * volScale, now + offset + 0.025);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.34);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(ctx.destination);
    src.start(now + offset);
  });
}
