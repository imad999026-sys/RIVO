import type { ShipRoomId } from '../../config/spaceShipMapConfig';

export type SpaceMusicMood =
  | 'INTRO'
  | 'ROLE'
  | 'EXPLORE'
  | 'SABOTAGE'
  | 'MEETING'
  | 'EJECTION'
  | 'VICTORY'
  | 'DEFEAT';

/**
 * Procedural spatial Web Audio soundscape & reactive sci-fi synth engine for Space Traitor.
 */
export class SpaceShipAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private musicTimer: number | null = null;
  private stepIdx = 0;
  private mood: SpaceMusicMood = 'INTRO';
  private muted = false;
  private disposed = false;
  private lastFootstepMs = 0;

  public unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.24;
        this.masterGain.connect(this.ctx.destination);
        this.startAmbientShipBed();
        this.startReactiveScore();
      } catch {
        this.ctx = null;
      }
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.24, this.ctx.currentTime, 0.06);
    }
  }

  private startAmbientShipBed(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.setValueAtTime(0.08, now);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    this.droneGain.connect(filter);
    filter.connect(this.masterGain);

    this.droneOsc1 = this.ctx.createOscillator();
    this.droneOsc1.type = 'sawtooth';
    this.droneOsc1.frequency.setValueAtTime(52, now);
    this.droneOsc1.connect(this.droneGain);
    this.droneOsc1.start(now);

    this.droneOsc2 = this.ctx.createOscillator();
    this.droneOsc2.type = 'triangle';
    this.droneOsc2.frequency.setValueAtTime(78.5, now);
    this.droneOsc2.connect(this.droneGain);
    this.droneOsc2.start(now);

    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.setValueAtTime(0, now);
    const sirenFilter = this.ctx.createBiquadFilter();
    sirenFilter.type = 'bandpass';
    sirenFilter.frequency.value = 640;
    this.sirenGain.connect(sirenFilter);
    sirenFilter.connect(this.masterGain);

    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'sawtooth';
    this.sirenOsc.frequency.setValueAtTime(520, now);
    this.sirenOsc.connect(this.sirenGain);
    this.sirenOsc.start(now);
  }

  private startReactiveScore(): void {
    if (this.musicTimer !== null) return;
    const scaleExplore = [146.83, 174.61, 220.0, 261.63, 293.66, 220.0, 174.61, 164.81];
    const scaleTense = [110.0, 116.54, 146.83, 164.81, 110.0, 130.81, 146.83, 103.83];
    const scaleVictory = [261.63, 329.63, 392.0, 523.25, 392.0, 440.0, 523.25, 659.25];

    this.musicTimer = window.setInterval(() => {
      if (this.disposed || !this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
        return;
      }
      const now = this.ctx.currentTime;
      const notes =
        this.mood === 'SABOTAGE' || this.mood === 'MEETING' || this.mood === 'DEFEAT'
          ? scaleTense
          : this.mood === 'VICTORY'
            ? scaleVictory
            : scaleExplore;

      const freq = notes[this.stepIdx % notes.length];
      this.stepIdx += 1;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const lp = this.ctx.createBiquadFilter();

      osc.type = this.mood === 'SABOTAGE' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(this.mood === 'SABOTAGE' ? 920 : 620, now);

      const peak = this.mood === 'SABOTAGE' ? 0.085 : this.mood === 'INTRO' ? 0.095 : 0.055;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.65);
    }, 520);
  }

  public updateAmbience(roomId: ShipRoomId, mood: SpaceMusicMood, elapsedSec: number): void {
    this.mood = mood;
    if (!this.ctx || !this.droneGain || !this.sirenGain || !this.sirenOsc || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const roomGain = roomId === 'reactor' || roomId === 'engine' ? 0.14 : roomId === 'navigation' ? 0.055 : 0.085;
    this.droneGain.gain.setTargetAtTime(roomGain, now, 0.2);

    if (mood === 'SABOTAGE') {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5.4);
      this.sirenOsc.frequency.setTargetAtTime(420 + pulse * 320, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(0.05 + pulse * 0.09, now, 0.04);
    } else {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
    }
  }

  public playDoorSlide(distanceMeters: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const atten = Math.max(0, 1 - distanceMeters / 18);
    if (atten <= 0.04) return;

    const now = this.ctx.currentTime;
    const dur = 0.34;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + dur);
    bp.Q.value = 2.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 * atten, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playFootstep(sprinting: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastFootstepMs < 80) return;
    this.lastFootstepMs = nowMs;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(sprinting ? 135 : 108, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.065);
    gain.gain.setValueAtTime(sprinting ? 0.11 : 0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playTaskComplete(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.075;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public playMeetingHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const t = now + i * 0.26;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.linearRampToValueAtTime(240, t + 0.22);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  public playAirlockWhoosh(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = 1.4;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / data.length) * Math.PI);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(980, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playRoleRevealSting(isTraitor: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const freqs = isTraitor ? [110, 155.56, 207.65] : [220, 277.18, 329.63, 440];
    freqs.forEach((f) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = isTraitor ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 1.4);
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.droneOsc1?.stop();
      this.droneOsc2?.stop();
      this.sirenOsc?.stop();
    } catch {
      // ignore
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
