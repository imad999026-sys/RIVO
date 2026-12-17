let audioCtx: AudioContext | null = null;

const SFX_STORAGE_KEY = 'rivo_game_sfx';
const HAPTIC_STORAGE_KEY = 'rivo_game_haptics';
const GIFT_MUTE_STORAGE_KEY = 'rivo_gift_sound_muted';

export function isGiftSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(GIFT_MUTE_STORAGE_KEY) === '1';
}

export function setGiftSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(GIFT_MUTE_STORAGE_KEY, muted ? '1' : '0');
}

export function isGameSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(SFX_STORAGE_KEY);
  return saved === null ? true : saved === '1';
}

export function setGameSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SFX_STORAGE_KEY, enabled ? '1' : '0');
}

export function isGameHapticsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(HAPTIC_STORAGE_KEY);
  return saved === null ? true : saved === '1';
}

export function setGameHapticsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(HAPTIC_STORAGE_KEY, enabled ? '1' : '0');
}

export function triggerHaptic(durationMs = 14): void {
  if (typeof navigator === 'undefined' || !isGameHapticsEnabled()) return;
  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore unsupported browsers
  }
}

const lastCueTimeMs = new Map<string, number>();

function canTriggerCue(key: string, minIntervalMs = 35): boolean {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const prev = lastCueTimeMs.get(key) ?? -Infinity;
  if (nowMs - prev < minIntervalMs) return false;
  lastCueTimeMs.set(key, nowMs);
  return true;
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playGiftSound(
  tierOrCinematic:
    | boolean
    | 'NORMAL'
    | 'PREMIUM'
    | 'CINEMATIC'
    | 'SMALL_FLOAT'
    | 'MEDIUM_CENTER'
    | 'LARGE_PARTICLES'
    | 'FULLSCREEN_CINEMATIC'
    | 'SERVER_EPIC'
) {
  if (isGiftSoundMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const raw =
    typeof tierOrCinematic === 'string'
      ? tierOrCinematic
      : tierOrCinematic
        ? 'CINEMATIC'
        : 'NORMAL';
  const tier =
    raw === 'FULLSCREEN_CINEMATIC' || raw === 'SERVER_EPIC' || raw === 'CINEMATIC'
      ? 'CINEMATIC'
      : raw === 'LARGE_PARTICLES' || raw === 'MEDIUM_CENTER' || raw === 'PREMIUM'
        ? 'PREMIUM'
        : 'NORMAL';

  if (tier === 'CINEMATIC') {
    // Grand royal harmonic fanfare swell (kept at controlled gain so live voice audio stays crystal clear)
    const freqs = [220, 277.18, 329.63, 440, 554.37, 659.25, 880, 1108.73];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f * 0.94, now + idx * 0.065);
      osc.frequency.exponentialRampToValueAtTime(f, now + idx * 0.065 + 0.42);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.044, now + idx * 0.065 + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + 2.8);
    });
    return;
  }

  if (tier === 'PREMIUM') {
    // Intermediate glowing harp arpeggio
    const notes = [440, 554.37, 659.25, 880, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.065);
      gain.gain.setValueAtTime(0.001, now + i * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.048, now + i * 0.065 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.68);
    });
    return;
  }

  // Basic clean crystalline sparkle chime
  const notes = [523.25, 659.25, 783.99];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + i * 0.065);
    gain.gain.setValueAtTime(0.001, now + i * 0.065);
    gain.gain.exponentialRampToValueAtTime(0.04, now + i * 0.065 + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + i * 0.065);
    osc.stop(now + i * 0.065 + 0.44);
  });
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    channel[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Plays custom Admin-uploaded gift soundUrl when available, otherwise triggers
 * unique bespoke Web Audio sound design for each of the 7 VIP gifts (or tier fallback).
 * Volume is kept balanced so live voice room audio remains crystal clear.
 */
export function playGiftEffectSound(options: {
  effectKey?: string | null;
  tier:
    | 'NORMAL'
    | 'PREMIUM'
    | 'CINEMATIC'
    | 'SMALL_FLOAT'
    | 'MEDIUM_CENTER'
    | 'LARGE_PARTICLES'
    | 'FULLSCREEN_CINEMATIC'
    | 'SERVER_EPIC';
  customSoundUrl?: string | null;
}) {
  if (isGiftSoundMuted()) return;
  if (options.customSoundUrl && typeof window !== 'undefined') {
    try {
      const audio = new Audio(options.customSoundUrl);
      audio.volume = 0.42;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          playGiftEffectSound({ effectKey: options.effectKey, tier: options.tier, customSoundUrl: null });
        });
      }
      return;
    } catch {
      // Fall through to Web Audio synthesis
    }
  }

  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const key = (options.effectKey || '').toLowerCase();

  // 1. VR Glasses — futuristic holographic portal electronic startup
  if (key.includes('vr-glasses') || key.includes('vr glasses')) {
    const sweep = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(180, now);
    sweep.frequency.exponentialRampToValueAtTime(1480, now + 0.45);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.Q.setValueAtTime(4, now);
    sweepGain.gain.setValueAtTime(0.001, now);
    sweepGain.gain.exponentialRampToValueAtTime(0.042, now + 0.14);
    sweepGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    sweep.connect(filter);
    filter.connect(sweepGain);
    sweepGain.connect(ctx.destination);
    sweep.start(now);
    sweep.stop(now + 0.65);

    [880, 1318.51, 1760].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.25 + i * 0.08);
      gain.gain.setValueAtTime(0.001, now + 0.25 + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.04, now + 0.28 + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9 + i * 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + 0.25 + i * 0.08);
      osc.stop(now + 0.95 + i * 0.08);
    });
    return;
  }

  // 2. Monster Ball — pulsing energy charge + crackling lightning impact
  if (key.includes('monster-ball') || key.includes('monster ball')) {
    // Sub energy impact
    const impact = ctx.createOscillator();
    const impGain = ctx.createGain();
    impact.type = 'sine';
    impact.frequency.setValueAtTime(210, now);
    impact.frequency.exponentialRampToValueAtTime(48, now + 0.42);
    impGain.gain.setValueAtTime(0.075, now);
    impGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    impact.connect(impGain);
    impGain.connect(ctx.destination);
    impact.start(now);
    impact.stop(now + 0.5);

    // Crackling high-voltage arcs
    [0.06, 0.22, 0.38, 0.55].forEach((offset) => {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.14);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800 + offset * 1800, now + offset);
      hp.Q.setValueAtTime(3.5, now + offset);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now + offset);
      ng.gain.exponentialRampToValueAtTime(0.055, now + offset + 0.015);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.13);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(ctx.destination);
      src.start(now + offset);
    });

    // Electric discharge chime
    [659.25, 987.77, 1318.51].forEach((f, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + 0.12 + idx * 0.07);
      g.gain.setValueAtTime(0.036, now + 0.12 + idx * 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72 + idx * 0.07);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + 0.12 + idx * 0.07);
      o.stop(now + 0.76 + idx * 0.07);
    });
    return;
  }

  // 3. Magic Lamp — mystical golden wind swirl + Arabian Hijaz harp arpeggio
  if (key.includes('magic-lamp') || key.includes('magic lamp')) {
    const whoosh = ctx.createBufferSource();
    whoosh.buffer = createNoiseBuffer(ctx, 1.35);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(350, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.8);
    bp.frequency.exponentialRampToValueAtTime(600, now + 1.3);
    bp.Q.setValueAtTime(2.8, now);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.001, now);
    wg.gain.exponentialRampToValueAtTime(0.04, now + 0.35);
    wg.gain.exponentialRampToValueAtTime(0.0001, now + 1.32);
    whoosh.connect(bp);
    bp.connect(wg);
    wg.connect(ctx.destination);
    whoosh.start(now);

    // Hijaz mystical scale: D5, Eb5, F#5, G5, A5, Bb5, C#6, D6
    const hijaz = [587.33, 622.25, 739.99, 783.99, 880, 932.33, 1108.73, 1174.66];
    hijaz.forEach((f, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + 0.15 + idx * 0.095);
      g.gain.setValueAtTime(0.001, now + 0.15 + idx * 0.095);
      g.gain.exponentialRampToValueAtTime(0.042, now + 0.19 + idx * 0.095);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9 + idx * 0.095);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + 0.15 + idx * 0.095);
      o.stop(now + 0.95 + idx * 0.095);
    });
    return;
  }

  // 4. Music Box — original crystalline celesta music-box melody
  if (key.includes('music-box') || key.includes('music box')) {
    const melody = [1046.5, 1318.51, 1567.98, 1975.53, 1760, 1567.98, 1318.51, 1567.98, 2093];
    melody.forEach((freq, idx) => {
      const t = now + idx * 0.17;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      overtone.frequency.setValueAtTime(freq * 2, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.046, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);
      const ovGain = ctx.createGain();
      ovGain.gain.setValueAtTime(0.012, t);
      ovGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      osc.connect(g);
      overtone.connect(ovGain);
      ovGain.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.72);
      overtone.stop(t + 0.3);
    });
    return;
  }

  // 5. Super Bike — high-speed revving sportbike engine sweep
  if (key.includes('super-bike') || key.includes('super bike')) {
    const engine = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    engine.type = 'sawtooth';
    sub.type = 'triangle';
    // Dual-gear acceleration rev
    engine.frequency.setValueAtTime(92, now);
    engine.frequency.exponentialRampToValueAtTime(340, now + 0.52);
    engine.frequency.setValueAtTime(215, now + 0.56);
    engine.frequency.exponentialRampToValueAtTime(510, now + 1.35);
    engine.frequency.exponentialRampToValueAtTime(140, now + 1.9);
    sub.frequency.setValueAtTime(46, now);
    sub.frequency.exponentialRampToValueAtTime(170, now + 0.52);
    sub.frequency.setValueAtTime(108, now + 0.56);
    sub.frequency.exponentialRampToValueAtTime(255, now + 1.35);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, now);
    lp.frequency.exponentialRampToValueAtTime(1850, now + 1.25);
    lp.frequency.exponentialRampToValueAtTime(450, now + 1.9);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.055, now + 0.12);
    g.gain.setValueAtTime(0.05, now + 1.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.95);
    engine.connect(lp);
    sub.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    engine.start(now);
    sub.start(now);
    engine.stop(now + 2.0);
    sub.stop(now + 2.0);
    return;
  }

  // 6. Luxury Yacht — rolling ocean surf + cinematic maritime chord swell
  if (key.includes('luxury-yacht') || key.includes('luxury yacht')) {
    const surf = ctx.createBufferSource();
    surf.buffer = createNoiseBuffer(ctx, 2.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260, now);
    lp.frequency.exponentialRampToValueAtTime(720, now + 1.05);
    lp.frequency.exponentialRampToValueAtTime(240, now + 2.4);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.001, now);
    sg.gain.exponentialRampToValueAtTime(0.042, now + 0.85);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 2.45);
    surf.connect(lp);
    lp.connect(sg);
    sg.connect(ctx.destination);
    surf.start(now);

    const yachtChord = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    yachtChord.forEach((f, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = idx < 2 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(f, now + 0.1 + idx * 0.08);
      g.gain.setValueAtTime(0.001, now + 0.1 + idx * 0.08);
      g.gain.exponentialRampToValueAtTime(0.036, now + 0.55 + idx * 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + 0.1 + idx * 0.08);
      o.stop(now + 2.65);
    });
    return;
  }

  // 7. Royal Castle — grand royal orchestral fanfare + firework bursts
  if (key.includes('royal-castle') || key.includes('royal castle')) {
    // Royal trumpet fanfare motif (C4 - G4 - C5 - E5 - G5 - C6)
    const fanfare: [number, number, number][] = [
      [261.63, 0.0, 0.55],
      [392.0, 0.18, 0.55],
      [523.25, 0.36, 0.75],
      [659.25, 0.56, 0.95],
      [783.99, 0.78, 1.3],
      [1046.5, 1.05, 1.9],
    ];
    fanfare.forEach(([freq, delay, dur]) => {
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o1.type = 'sawtooth';
      o2.type = 'triangle';
      o1.frequency.setValueAtTime(freq, now + delay);
      o2.frequency.setValueAtTime(freq * 1.003, now + delay);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now + delay);
      g.gain.setValueAtTime(0.001, now + delay);
      g.gain.exponentialRampToValueAtTime(0.044, now + delay + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      o1.start(now + delay);
      o2.start(now + delay);
      o1.stop(now + delay + dur + 0.05);
      o2.stop(now + delay + dur + 0.05);
    });

    // Firework shimmer bursts at 1.25s and 1.85s
    [1.25, 1.85].forEach((offset) => {
      const burst = ctx.createBufferSource();
      burst.buffer = createNoiseBuffer(ctx, 0.4);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now + offset);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, now + offset);
      bg.gain.exponentialRampToValueAtTime(0.048, now + offset + 0.02);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.38);
      burst.connect(bp);
      bp.connect(bg);
      bg.connect(ctx.destination);
      burst.start(now + offset);
    });
    return;
  }

  // 8. Sports Car — turbo revving sweep
  if (key.includes('sports-car') || key.includes('sports car')) {
    const rev = ctx.createOscillator();
    const g = ctx.createGain();
    rev.type = 'sawtooth';
    rev.frequency.setValueAtTime(95, now);
    rev.frequency.exponentialRampToValueAtTime(420, now + 0.55);
    rev.frequency.exponentialRampToValueAtTime(160, now + 0.9);
    rev.frequency.exponentialRampToValueAtTime(520, now + 1.45);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.045, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);
    rev.connect(g);
    g.connect(ctx.destination);
    rev.start(now);
    rev.stop(now + 1.7);
    return;
  }

  // 9. Fireworks Show — whistling launch + 3 shimmering sky bursts
  if (key.includes('fireworks')) {
    [0.05, 0.55, 1.05].forEach((offset) => {
      const burst = ctx.createBufferSource();
      burst.buffer = createNoiseBuffer(ctx, 0.42);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 - offset * 500, now + offset);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, now + offset);
      bg.gain.exponentialRampToValueAtTime(0.055, now + offset + 0.02);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.4);
      burst.connect(bp);
      bp.connect(bg);
      bg.connect(ctx.destination);
      burst.start(now + offset);
    });
    return;
  }

  // 10. Dragon / Phoenix / Golden Lion / RIVO Legend / Universe Galaxy — majestic soaring fanfare
  if (
    key.includes('dragon') ||
    key.includes('phoenix') ||
    key.includes('lion') ||
    key.includes('legend') ||
    key.includes('galaxy')
  ) {
    const chord = [220, 329.63, 440, 554.37, 659.25, 880];
    chord.forEach((freq, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      o.frequency.setValueAtTime(freq, now + idx * 0.11);
      g.gain.setValueAtTime(0.001, now + idx * 0.11);
      g.gain.exponentialRampToValueAtTime(0.04, now + idx * 0.11 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 1.45);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + idx * 0.11);
      o.stop(now + idx * 0.11 + 1.5);
    });
    return;
  }

  playGiftSound(options.tier);
}

export type GameSoundCue =
  | 'move'
  | 'win'
  | 'lose'
  | 'card'
  | 'strike'
  | 'pocket'
  | 'uno'
  | 'reveal'
  | 'ready'
  | 'join'
  | 'emote'
  | 'step'
  | 'start'
  | 'dice'
  | 'hop'
  | 'capture';

export function playGameCue(kind: GameSoundCue) {
  if (!isGameSoundEnabled()) return;
  if (!canTriggerCue(`cue:${kind}`, kind === 'hop' || kind === 'step' ? 40 : 35)) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  if (kind === 'dice') {
    // Crisp wooden-table ivory dice rattle (4 percussive micro-clacks + warm woody settle)
    const clacks = [0, 0.055, 0.115, 0.19, 0.27];
    clacks.forEach((offset, idx) => {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.035);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450 + idx * 240, now + offset);
      bp.Q.setValueAtTime(3.2, now + offset);
      const ng = ctx.createGain();
      const peak = idx === clacks.length - 1 ? 0.075 : 0.05;
      ng.gain.setValueAtTime(0.001, now + offset);
      ng.gain.exponentialRampToValueAtTime(peak, now + offset + 0.005);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.032);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(now + offset);

      const knock = ctx.createOscillator();
      const kg = ctx.createGain();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(340 + idx * 55, now + offset);
      knock.frequency.exponentialRampToValueAtTime(140, now + offset + 0.03);
      kg.gain.setValueAtTime(0.04, now + offset);
      kg.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.035);
      knock.connect(kg);
      kg.connect(ctx.destination);
      knock.start(now + offset);
      knock.stop(now + offset + 0.04);
    });
    return;
  }

  if (kind === 'hop') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.045);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
    return;
  }

  if (kind === 'capture') {
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(420, now);
    thud.frequency.exponentialRampToValueAtTime(110, now + 0.14);
    tg.gain.setValueAtTime(0.07, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    thud.connect(tg);
    tg.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.17);

    [587.33, 880].forEach((f, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, now + 0.05 + idx * 0.055);
      g.gain.setValueAtTime(0.045, now + 0.05 + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24 + idx * 0.055);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + 0.05 + idx * 0.055);
      o.stop(now + 0.26 + idx * 0.055);
    });
    return;
  }

  if (kind === 'ready') {
    const notes = [523.25, 659.25];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(0.001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.2);
    });
    return;
  }

  if (kind === 'join') {
    const notes = [440, 587.33, 783.99];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      gain.gain.setValueAtTime(0.001, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.04, now + idx * 0.055 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.24);
    });
    return;
  }

  if (kind === 'emote') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.12);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
    return;
  }

  if (kind === 'step') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.045);
    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
    return;
  }

  if (kind === 'start') {
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.075);
      gain.gain.setValueAtTime(0.001, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.075 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.36);
    });
    return;
  }

  if (kind === 'win') {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
    return;
  }

  if (kind === 'lose') {
    const notes = [392, 349.23, 293.66];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.12);
      gain.gain.setValueAtTime(0.03, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.28);
    });
    return;
  }

  if (kind === 'strike') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.07);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
    return;
  }

  if (kind === 'pocket') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.12);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    const chime = ctx.createOscillator();
    const cg = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(784, now + 0.05);
    chime.frequency.exponentialRampToValueAtTime(1046.5, now + 0.16);
    cg.gain.setValueAtTime(0.04, now + 0.05);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    chime.connect(cg);
    cg.connect(ctx.destination);
    chime.start(now + 0.05);
    chime.stop(now + 0.26);
    return;
  }

  if (kind === 'uno') {
    const notes = [659.25, 880];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);
      gain.gain.setValueAtTime(0.045, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.2);
    });
    return;
  }

  if (kind === 'reveal') {
    const notes = [293.66, 369.99, 440, 587.33];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.07);
      gain.gain.setValueAtTime(0.045, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.36);
    });
    return;
  }

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(kind === 'card' ? 680 : 360, now);
  osc.frequency.exponentialRampToValueAtTime(kind === 'card' ? 440 : 190, now + 0.085);
  gain.gain.setValueAtTime(0.045, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.11);
}

export type TabletopCollisionKind =
  | 'wood_clack'
  | 'dice_bounce'
  | 'carrom_strike'
  | 'carrom_coin'
  | 'pool_cue'
  | 'pool_ball'
  | 'pool_pocket'
  | 'chess_place'
  | 'chess_capture';

/**
 * Procedural physical collision sounds for tabletop board games
 * (crisp ivory dice bounce, wooden carrom clacks, phenolic pool ball clicks, weighted chess placement).
 */
export function playTabletopCollision(kind: TabletopCollisionKind, intensity = 0.8) {
  if (!isGameSoundEnabled()) return;
  if (!canTriggerCue(`tbl:${kind}`, 35)) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const vol = Math.max(0.15, Math.min(1, intensity));

  if (kind === 'pool_ball') {
    // High-Q sharp phenolic resin ball clack (~2.9 kHz transient + dry woody click)
    const click = ctx.createOscillator();
    const cg = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(2950 + Math.random() * 220, now);
    click.frequency.exponentialRampToValueAtTime(980, now + 0.022);
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.exponentialRampToValueAtTime(0.075 * vol, now + 0.002);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    click.connect(cg);
    cg.connect(ctx.destination);
    click.start(now);
    click.stop(now + 0.036);

    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.02);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400, now);
    bp.Q.setValueAtTime(5.5, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.055 * vol, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    return;
  }

  if (kind === 'pool_cue') {
    // Leather cue-tip thwack against cue ball
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);
    g.gain.setValueAtTime(0.07 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
    return;
  }

  if (kind === 'pool_pocket') {
    // Soft leather pocket drop + wooden rail rattle
    const drop = ctx.createOscillator();
    const dg = ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(210, now);
    drop.frequency.exponentialRampToValueAtTime(72, now + 0.11);
    dg.gain.setValueAtTime(0.07 * vol, now);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    drop.connect(dg);
    dg.connect(ctx.destination);
    drop.start(now);
    drop.stop(now + 0.15);

    const rattle = ctx.createBufferSource();
    rattle.buffer = createNoiseBuffer(ctx, 0.08);
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(680, now + 0.04);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.03 * vol, now + 0.04);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    rattle.connect(lp);
    lp.connect(rg);
    rg.connect(ctx.destination);
    rattle.start(now + 0.04);
    return;
  }

  if (kind === 'carrom_strike' || kind === 'carrom_coin') {
    // Crisp acrylic/hardwood disc snap gliding on powdered plywood
    const baseFreq = kind === 'carrom_strike' ? 1850 : 2250;
    const snap = ctx.createOscillator();
    const sg = ctx.createGain();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(baseFreq + Math.random() * 180, now);
    snap.frequency.exponentialRampToValueAtTime(520, now + 0.03);
    sg.gain.setValueAtTime(0.065 * vol, now);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    snap.connect(sg);
    sg.connect(ctx.destination);
    snap.start(now);
    snap.stop(now + 0.042);

    const slide = ctx.createBufferSource();
    slide.buffer = createNoiseBuffer(ctx, 0.09);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1600, now);
    hp.Q.setValueAtTime(1.8, now);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.018 * vol, now);
    hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    slide.connect(hp);
    hp.connect(hg);
    hg.connect(ctx.destination);
    slide.start(now);
    return;
  }

  if (kind === 'chess_place' || kind === 'chess_capture') {
    // Weighted Staunton wooden piece set firmly onto inlaid wood/marble board
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(kind === 'chess_capture' ? 320 : 260, now);
    body.frequency.exponentialRampToValueAtTime(86, now + 0.075);
    bg.gain.setValueAtTime((kind === 'chess_capture' ? 0.085 : 0.06) * vol, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    body.connect(bg);
    bg.connect(ctx.destination);
    body.start(now);
    body.stop(now + 0.09);

    const tap = ctx.createBufferSource();
    tap.buffer = createNoiseBuffer(ctx, 0.03);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(kind === 'chess_capture' ? 1400 : 1050, now);
    bp.Q.setValueAtTime(2.6, now);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.045 * vol, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    tap.connect(bp);
    bp.connect(tg);
    tg.connect(ctx.destination);
    tap.start(now);
    return;
  }

  // wood_clack or dice_bounce
  const knock = ctx.createOscillator();
  const kg = ctx.createGain();
  knock.type = 'triangle';
  knock.frequency.setValueAtTime(kind === 'dice_bounce' ? 520 + Math.random() * 140 : 410, now);
  knock.frequency.exponentialRampToValueAtTime(160, now + 0.032);
  kg.gain.setValueAtTime(0.055 * vol, now);
  kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
  knock.connect(kg);
  kg.connect(ctx.destination);
  knock.start(now);
  knock.stop(now + 0.042);
}

/**
 * Starts a subtle, warm acoustic room ambience bed for tabletop scenes
 * (very low volume so voice chat remains crystal clear). Returns a cleanup stopper.
 */
export function startRoomAmbience(
  room: 'ludo_royale' | 'carrom_adda' | 'pool_8ball' | 'chess_duel'
): () => void {
  if (typeof window === 'undefined' || !isGameSoundEnabled()) {
    return () => {};
  }
  const ctx = getCtx();
  if (!ctx) return () => {};

  const sampleCount = Math.floor(ctx.sampleRate * 3);
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Warm pink-tinted acoustic room noise
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < sampleCount; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.018) * 0.35;
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const freqByRoom: Record<typeof room, number> = {
    ludo_royale: 420,
    carrom_adda: 540,
    pool_8ball: 340,
    chess_duel: 290,
  };
  filter.frequency.value = freqByRoom[room];

  const gain = ctx.createGain();
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.011, now + 0.9);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  try {
    src.start(now);
  } catch {
    return () => {};
  }

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      window.setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      }, 280);
    } catch {
      // ignore
    }
  };
}

