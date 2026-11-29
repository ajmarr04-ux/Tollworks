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
  violet: 'a'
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
  private lastChuteTimeMs = -Infinity;
  private lastStruckPitch: Pitch = 'quartz';
  private enabled = true;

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

  /** Must be called from a user gesture (pointerdown/touchstart) on iOS Safari. */
  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 1.0 : 0.0;
      this.masterGain.connect(this.ctx.destination);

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
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.loadAllSamples();
    }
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
        }
        break;
      }
      case 'crystalFractured': {
        this.fractureTimestamps = this.fractureTimestamps.filter((t) => now - t <= 1000);
        if (this.fractureTimestamps.length >= WebAudioEngine.MAX_FRACTURES_PER_SEC) return;
        this.fractureTimestamps.push(now);
        const comboBoost = 0.12 * Math.max(event.k - 1, 0);
        const gain = Math.min(0.45 + comboBoost, 0.95);
        this.playSample(`ping_${PITCH_SUFFIX[event.pitch]}`, gain);
        if (event.k >= 2) {
          // Consonant harmonic overtone accent so ×k interference is audibly unmistakable
          this.playSample('ping_g', Math.min(0.24 + 0.08 * (event.k - 2), 0.5), 1.0);
        }
        break;
      }
      case 'sealStage': {
        // Low gong + consonant C-major pentatonic chord cluster (Spec Section 8)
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
        this.playSample('striker_tick', 0.28);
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
      default:
        break;
    }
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
