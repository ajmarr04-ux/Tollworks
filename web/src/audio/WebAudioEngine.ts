import type { GameEvent, Pitch } from '../core/types';
import { PITCH_ORDER } from '../core/types';

type SampleKey =
  | `bell_great_${string}`
  | `bell_secondary_${string}`
  | `ping_${string}`
  | 'striker_tick'
  | 'chute_chime';

const PITCH_SUFFIX: Record<Pitch, string> = {
  quartz: 'c',
  amber: 'd',
  cobalt: 'e',
  verdigris: 'g',
  violet: 'a',
  sky: 'a'
};

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gainNode: GainNode;
  gain: number;
  id: number;
}

/**
 * Low-latency Web Audio engine with hall reverb, 24-voice polyphony, and 12/s fracture cap.
 * Automatically unlocks AudioContext on first iOS Safari touch gesture.
 */
export class WebAudioEngine {
  private static readonly MAX_VOICES = 24;
  private static readonly MAX_FRACTURES_PER_SEC = 12;
  private static readonly DEDUP_WINDOW_MS = 200;
  private static readonly MIN_CHUTE_INTERVAL_MS = 120;

  private ctx: AudioContext | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<SampleKey, AudioBuffer>();
  private loadingStarted = false;

  private activeVoices: ActiveVoice[] = [];
  private nextVoiceID = 1;
  private pendingStrikes: Array<{ pitch: Pitch; timeMs: number }> = [];
  private fractureTimestamps: number[] = [];
  private allFractureTimestamps: number[] = [];
  private lastChuteTimeMs = -Infinity;
  private lastRelayTimeMs = -Infinity;
  private lastBlockedTimeMs = -Infinity;
  private lastStruckPitch: Pitch = 'quartz';
  private enabled = true;
  private strikerTickEnabled = true;

  // Sustained Hum drone + Crescendo choir pad + fracture shimmer bed (Spec Section 8)
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private dronePitchGains: GainNode[] = [];
  private crescendoGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private droneInitialized = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  set isEnabled(value: boolean) {
    this.enabled = value;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(value ? 1.0 : 0.0, this.ctx.currentTime, 0.015);
    }
    if (!value) {
      this.stopAllVoices();
    }
  }

  setStrikerTickEnabled(value: boolean): void {
    this.strikerTickEnabled = value;
  }

  /** Must be called from a user gesture (pointerdown/touchstart) on iOS Safari. */
  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      // Soft master bus limiter so peak 24-voice cascades + Crescendo + Seal gong never clip
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;
      compressor.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 1.0 : 0.0;
      this.masterGain.connect(compressor);

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.72;
      this.dryGain.connect(this.masterGain);

      const convolver = this.ctx.createConvolver();
      convolver.buffer = this.createHallImpulse(this.ctx, 3.2, 2.4);

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.34;
      convolver.connect(this.wetGain);
      this.wetGain.connect(this.masterGain);

      // Route dry bus into reverb too
      this.dryGain.connect(convolver);

      this.initHumDrone(this.ctx, convolver);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.loadAllSamples();
    }
  }

  /** Smoothly modulates the sustained Hum pad, Crescendo choir layer, and fracture shimmer bed. */
  updateHum(humLevel: number, inCrescendo: boolean, unlockedChambers = 5): void {
    if (!this.ctx || !this.droneGain || !this.droneFilter || !this.crescendoGain) return;
    const h = this.enabled ? Math.min(Math.max(humLevel, 0), 1) : 0;
    const now = this.ctx.currentTime;
    const targetGain = h * 0.12;
    const targetCutoff = 160 + h * 740 + (inCrescendo ? 450 : 0);
    this.droneGain.gain.setTargetAtTime(targetGain, now, 0.18);
    this.droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.22);
    this.crescendoGain.gain.setTargetAtTime(this.enabled && inCrescendo ? 0.11 : 0.0, now, 0.35);

    // Open pentatonic drone voices progressively as chambers/pitches unlock
    const activePitches = Math.max(1, Math.min(unlockedChambers, this.dronePitchGains.length));
    const perVoice = 0.75 / activePitches;
    for (let i = 0; i < this.dronePitchGains.length; i++) {
      this.dronePitchGains[i].gain.setTargetAtTime(i < activePitches ? perVoice : 0.0, now, 0.4);
    }

    // Crossfade fracture shimmer bed when fracture rate exceeds 12/s (Spec Section 8)
    if (this.shimmerGain) {
      const perfNow = performance.now();
      this.allFractureTimestamps = this.allFractureTimestamps.filter((t) => perfNow - t <= 1000);
      const shimmerTarget = this.enabled
        ? WebAudioEngine.shimmerGainForRate(this.allFractureTimestamps.length)
        : 0;
      this.shimmerGain.gain.setTargetAtTime(shimmerTarget, now, 0.25);
    }
  }

  /** Soft pentatonic chord played when the offline progress card is shown/collected (Spec §11). */
  playOfflineChord(): void {
    this.unlock();
    if (!this.enabled) return;
    this.playSample('bell_secondary_c', 0.36);
    this.playSample('bell_secondary_e', 0.28);
    this.playSample('bell_secondary_g', 0.26);
  }

  playStrikeImmediately(pitch: Pitch, amplitude: number): void {
    this.unlock();
    if (!this.enabled) return;
    const now = performance.now();
    this.prunePendingStrikes(now);
    this.pendingStrikes.push({ pitch, timeMs: now });
    this.lastStruckPitch = pitch;
    const gain = WebAudioEngine.loudnessGain(amplitude);
    this.playSample(`bell_great_${PITCH_SUFFIX[pitch]}`, gain);
  }

  handleEvent(event: GameEvent): void {
    if (!this.enabled) return;
    const now = performance.now();

    switch (event.type) {
      case 'waveSpawned': {
        if (event.wave.sourceKind === 'bell') {
          this.prunePendingStrikes(now);
          const idx = this.pendingStrikes.findIndex((p) => p.pitch === event.wave.pitch);
          if (idx !== -1) {
            this.pendingStrikes.splice(idx, 1);
            return;
          }
          this.lastStruckPitch = event.wave.pitch;
          this.playSample(
            `bell_great_${PITCH_SUFFIX[event.wave.pitch]}`,
            WebAudioEngine.loudnessGain(event.wave.a0)
          );
        } else if (event.wave.sourceKind === 'secondaryBell') {
          this.playSample(
            `bell_secondary_${PITCH_SUFFIX[event.wave.pitch]}`,
            WebAudioEngine.loudnessGain(event.wave.a0) * 0.72
          );
        }
        break;
      }
      case 'hollowBurst': {
        this.playSample('bell_great_g', 0.65);
        this.playSample('bell_secondary_g', 0.45);
        break;
      }
      case 'crystalFractured': {
        this.allFractureTimestamps.push(now);
        this.fractureTimestamps = this.fractureTimestamps.filter((t) => now - t <= 1000);
        if (this.fractureTimestamps.length >= WebAudioEngine.MAX_FRACTURES_PER_SEC) return;
        this.fractureTimestamps.push(now);
        const comboBoost = 0.12 * Math.max(event.k - 1, 0);
        const gain = Math.min(0.45 + comboBoost, 0.95);
        this.playSample(`ping_${PITCH_SUFFIX[event.pitch]}`, gain);
        if (event.k >= 2) {
          this.playSample('ping_g', Math.min(0.24 + 0.08 * (event.k - 2), 0.5), 1.0);
        }
        break;
      }
      case 'sealBlocked':
      case 'crystalBlocked': {
        if (now - this.lastBlockedTimeMs < 350) return;
        this.lastBlockedTimeMs = now;
        // Dull muted "tink" indicating k < requiredK
        this.playSample('striker_tick', 0.34, 0.68);
        break;
      }
      case 'mossScraped': {
        if (now - this.lastChuteTimeMs < WebAudioEngine.MIN_CHUTE_INTERVAL_MS) return;
        this.lastChuteTimeMs = now;
        this.playSample('chute_chime', 0.22, 1.15);
        break;
      }
      case 'alloySmelted': {
        this.playSample('bell_secondary_d', 0.28, 0.9);
        break;
      }
      case 'pylonRelayed':
      case 'mirrorReflected': {
        if (now - this.lastRelayTimeMs < 140) return;
        this.lastRelayTimeMs = now;
        this.playSample(`bell_secondary_${PITCH_SUFFIX[event.pitch]}`, 0.22, 1.0);
        break;
      }
      case 'crescendoStarted': {
        this.playSample('bell_great_c', 0.72);
        this.playSample('bell_secondary_e', 0.45);
        this.playSample('bell_secondary_g', 0.42);
        break;
      }
      case 'sealStage': {
        this.playSample('bell_great_c', 0.85, 0.55);
        this.playSample('bell_secondary_c', 0.42);
        this.playSample('bell_secondary_e', 0.36);
        this.playSample('bell_secondary_g', 0.34);
        if (event.stage >= 5) {
          this.playSample('bell_secondary_d', 0.38);
          this.playSample('bell_secondary_a', 0.34);
        }
        break;
      }
      case 'discovery': {
        if (event.id !== 'discovery.first_strike') {
          this.playSample('bell_secondary_g', 0.32);
          this.playSample('ping_c', 0.28);
        }
        break;
      }
      case 'beat':
        if (this.strikerTickEnabled) {
          this.playSample('striker_tick', 0.28);
        }
        break;
      case 'trueStrike':
        this.playSample(`bell_secondary_${PITCH_SUFFIX[this.lastStruckPitch]}`, 0.55);
        break;
      case 'shardsBanked': {
        if (now - this.lastChuteTimeMs < WebAudioEngine.MIN_CHUTE_INTERVAL_MS) return;
        this.lastChuteTimeMs = now;
        const raw = 0.18 + 0.08 * Math.log10(Math.max(event.amount, 1));
        const gain = Number.isFinite(raw) ? Math.min(Math.max(raw, 0.18), 0.45) : 0.18;
        this.playSample('chute_chime', gain);
        break;
      }
      case 'lidBroken':
        this.playBirdsong();
        break;
      default:
        break;
    }
  }

  /**
   * Procedural non-pentatonic birdsong played when the Lid breaks into daylight (Spec Section 7).
   */
  playBirdsong(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Three natural non-pentatonic melodic phrases (F#6 / B6 / C#7 glides)
    const phrases = [
      { delay: 0.15, f0: 2793, f1: 3729, f2: 3322, dur: 0.24 },
      { delay: 0.48, f0: 3136, f1: 4186, f2: 3520, dur: 0.22 },
      { delay: 1.05, f0: 2489, f1: 3699, f2: 2960, dur: 0.28 },
      { delay: 1.42, f0: 3322, f1: 4434, f2: 3951, dur: 0.25 },
      { delay: 2.1, f0: 2960, f1: 3951, f2: 3136, dur: 0.3 }
    ];

    for (const p of phrases) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t0 = now + p.delay;
      osc.frequency.setValueAtTime(p.f0, t0);
      osc.frequency.exponentialRampToValueAtTime(p.f1, t0 + p.dur * 0.45);
      osc.frequency.exponentialRampToValueAtTime(p.f2, t0 + p.dur);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.11, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + p.dur + 0.02);
    }
  }

  private initHumDrone(ctx: AudioContext, reverbNode: ConvolverNode): void {
    if (this.droneInitialized || !this.masterGain) return;
    this.droneInitialized = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.9;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0;

    // Pentatonic C2, D2, E2, G2, A2 sustained pad (opened as chambers unlock)
    const freqs = [65.41, 73.42, 82.41, 98.0, 110.0];
    this.dronePitchGains = [];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freqs[i];
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.5 : 0.0;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      this.dronePitchGains.push(g);
    }

    filter.connect(droneGain);
    droneGain.connect(this.masterGain);
    droneGain.connect(reverbNode);

    // Crescendo choir / sub swell layer (C3 + E3 + G3 + C2 sub)
    const crescGain = ctx.createGain();
    crescGain.gain.value = 0;
    const crescFreqs = [65.41, 130.81, 164.81, 196.0];
    for (const f of crescFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.25;
      osc.connect(g);
      g.connect(crescGain);
      osc.start();
    }
    crescGain.connect(reverbNode);
    crescGain.connect(this.masterGain);

    // Looping glassy shimmer bed crossfaded above 12 fractures/sec (Spec Section 8)
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'bandpass';
    shimmerFilter.frequency.value = 1480;
    shimmerFilter.Q.value = 1.4;

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0;

    const shimmerFreqs = [1046.5, 1318.5, 1567.98, 2093.0]; // C6, E6, G6, C7
    for (let i = 0; i < shimmerFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = shimmerFreqs[i];
      osc.detune.value = (i - 1.5) * 4.5;
      const g = ctx.createGain();
      g.gain.value = 0.18;
      osc.connect(g);
      g.connect(shimmerFilter);
      osc.start();
    }
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(reverbNode);

    this.droneFilter = filter;
    this.droneGain = droneGain;
    this.crescendoGain = crescGain;
    this.shimmerGain = shimmerGain;
  }

  static shimmerGainForRate(fracturesPerSec: number): number {
    if (!Number.isFinite(fracturesPerSec) || fracturesPerSec <= WebAudioEngine.MAX_FRACTURES_PER_SEC) {
      return 0;
    }
    const overflow = fracturesPerSec - WebAudioEngine.MAX_FRACTURES_PER_SEC;
    return Math.min(0.015 + overflow * 0.008, 0.11);
  }

  static loudnessGain(amplitude: number): number {
    if (!Number.isFinite(amplitude)) return amplitude === Infinity ? 1.0 : 0.1;
    const safe = Math.max(amplitude, 1e-6);
    const raw = 0.25 + 0.15 * Math.log10(safe / 10);
    return Number.isFinite(raw) ? Math.min(Math.max(raw, 0.1), 1.0) : 0.1;
  }

  private playSample(key: SampleKey, gain: number, playbackRate = 1.0): void {
    if (!this.ctx || !this.dryGain || !this.enabled) return;
    const buffer = this.buffers.get(key);
    if (!buffer) return;

    if (this.activeVoices.length >= WebAudioEngine.MAX_VOICES) {
      let quietestIdx = 0;
      for (let i = 1; i < this.activeVoices.length; i++) {
        const cur = this.activeVoices[i];
        const best = this.activeVoices[quietestIdx];
        if (cur.gain < best.gain || (cur.gain === best.gain && cur.id < best.id)) {
          quietestIdx = i;
        }
      }
      const stolen = this.activeVoices.splice(quietestIdx, 1)[0];
      try {
        stolen.source.stop();
      } catch {
        // Already ended
      }
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;

    const gainNode = this.ctx.createGain();
    const safeGain = Math.min(Math.max(gain, 0), 1);
    gainNode.gain.value = safeGain;

    source.connect(gainNode);
    gainNode.connect(this.dryGain);

    const voice: ActiveVoice = { source, gainNode, gain: safeGain, id: this.nextVoiceID++ };
    this.activeVoices.push(voice);

    source.onended = () => {
      const idx = this.activeVoices.indexOf(voice);
      if (idx !== -1) this.activeVoices.splice(idx, 1);
      gainNode.disconnect();
    };

    source.start(0);
  }

  private stopAllVoices(): void {
    for (const v of this.activeVoices) {
      try {
        v.source.stop();
      } catch {
        // Ignore
      }
    }
    this.activeVoices = [];
  }

  private prunePendingStrikes(now: number): void {
    this.pendingStrikes = this.pendingStrikes.filter(
      (p) => now - p.timeMs <= WebAudioEngine.DEDUP_WINDOW_MS
    );
  }

  private async loadAllSamples(): Promise<void> {
    if (!this.ctx) return;
    const keys: SampleKey[] = ['striker_tick', 'chute_chime'];
    for (const p of PITCH_ORDER) {
      const s = PITCH_SUFFIX[p];
      keys.push(`bell_great_${s}`, `bell_secondary_${s}`, `ping_${s}`);
    }

    await Promise.all(
      keys.map(async (key) => {
        try {
          const resp = await fetch(`./audio/${key}.wav`);
          if (!resp.ok || !this.ctx) return;
          const arrayBuf = await resp.arrayBuffer();
          const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
          this.buffers.set(key, audioBuf);
        } catch {
          // Fail softly if sample unavailable
        }
      })
    );
  }

  private createHallImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.6;
      }
    }
    return impulse;
  }
}
