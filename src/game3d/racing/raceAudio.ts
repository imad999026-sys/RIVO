import { isGameSoundEnabled } from '../../lib/sound';

/**
 * Procedural Web Audio synthesizer for Kart Smash:
 * - Continuous RPM-tracked sports-car engine note (with gear shift steps)
 * - Continuous tire squeal noise modulated by drift / lateral slip
 * - One-shot cues: countdown beeps, nitro whoosh, collision bounce, checkpoint & lap chimes
 */
export class KartRaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOscMain: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private squealSource: AudioBufferSourceNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;

  private started = false;
  private disposed = false;

  public unlock() {
    if (this.disposed || this.started || typeof window === 'undefined') return;
    if (!isGameSoundEnabled()) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const master = ctx.createGain();
      master.gain.value = 0.18;
      master.connect(ctx.destination);

      // Dual-oscillator sports engine through warm lowpass filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      filter.Q.value = 3.2;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.001;
      filter.connect(engGain);
      engGain.connect(master);

      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      oscMain.frequency.value = 62;
      oscMain.connect(filter);
      oscMain.start();

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 31;
      oscSub.connect(filter);
      oscSub.start();

      // Bandpass filtered white noise for tire squeal
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const sqFilter = ctx.createBiquadFilter();
      sqFilter.type = 'bandpass';
      sqFilter.frequency.value = 1750;
      sqFilter.Q.value = 7.5;

      const sqGain = ctx.createGain();
      sqGain.gain.value = 0.0001;

      noiseSrc.connect(sqFilter);
      sqFilter.connect(sqGain);
      sqGain.connect(master);
      noiseSrc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.engineOscMain = oscMain;
      this.engineOscSub = oscSub;
      this.engineFilter = filter;
      this.engineGain = engGain;
      this.squealSource = noiseSrc;
      this.squealFilter = sqFilter;
      this.squealGain = sqGain;
      this.started = true;
    } catch {
      // Ignore browser autoplay restrictions until next user gesture
    }
  }

  public update(params: {
    speedRatio: number; // 0..1.35
    throttle: number; // 0..1
    driftIntensity: number; // 0..1
    nitroActive: boolean;
  }) {
    if (!this.started || !this.ctx || !this.engineOscMain || !this.engineOscSub || !this.engineFilter || !this.engineGain || !this.squealGain || !this.squealFilter) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    const enabled = isGameSoundEnabled();
    const now = this.ctx.currentTime;
    if (!enabled) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.06);
      this.squealGain.gain.setTargetAtTime(0.0001, now, 0.06);
      return;
    }

    const sp = Math.max(0, Math.min(1.4, params.speedRatio));
    // Simulate 5-gear stepped RPM sawtooth for authentic sports car sound
    const gearFloat = sp * 4.2;
    const gearFraction = gearFloat - Math.floor(gearFloat);
    const rpmNorm = Math.min(1, 0.28 + gearFraction * 0.65 + sp * 0.25);

    const baseHz = 58 + rpmNorm * 148 + (params.nitroActive ? 34 : 0);
    this.engineOscMain.frequency.setTargetAtTime(baseHz, now, 0.045);
    this.engineOscSub.frequency.setTargetAtTime(baseHz * 0.5, now, 0.045);

    const cutoff = 210 + rpmNorm * 880 + (params.nitroActive ? 450 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);

    const engVol = 0.08 + params.throttle * 0.14 + sp * 0.06;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.06);

    const sqLevel = Math.max(0, Math.min(1, params.driftIntensity));
    this.squealFilter.frequency.setTargetAtTime(1450 + sqLevel * 580, now, 0.05);
    this.squealGain.gain.setTargetAtTime(sqLevel > 0.08 ? sqLevel * 0.17 : 0.0001, now, 0.04);
  }

  public playCountdownBeep(isGo: boolean) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.34 : 0.14, isGo ? 'triangle' : 'sine', 0.24);
  }

  public playNitroBurst() {
    if (!this.ctx || !this.masterGain || !isGameSoundEnabled()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.28);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  public playCollision(strength = 0.6) {
    const s = Math.max(0.2, Math.min(1, strength));
    this.playTone(95 + s * 35, 0.13, 'triangle', 0.22 * s);
  }

  public playCheckpoint() {
    this.playTone(660, 0.08, 'sine', 0.12);
  }

  public playLapComplete(finalLap: boolean) {
    this.playTone(finalLap ? 988 : 740, 0.16, 'triangle', 0.22);
    window.setTimeout(() => {
      this.playTone(finalLap ? 1318 : 988, 0.24, 'triangle', 0.22);
    }, 110);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ) {
    if (!this.ctx || !this.masterGain || !isGameSoundEnabled()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public dispose() {
    this.disposed = true;
    try {
      this.engineOscMain?.stop();
      this.engineOscSub?.stop();
      this.squealSource?.stop();
    } catch {
      // ignore already stopped
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.started = false;
  }
}
