import type { StatSheet } from './statSheet';
import type {
  ContentDB,
  GameEvent,
  GameState,
  Pitch,
  SourceKind,
  Vec2,
  Wave
} from './types';
import { pitchIndex, waveAmplitude, waveRadius } from './types';

export interface StrainApplication {
  crystalID: number;
  k: number;
  strain: number;
  maxGeneration: number;
}

export interface WaveImage {
  imageIndex: number;
  origin: Vec2;
  ampMultiplier: number;
}

interface BufferedHit {
  waveKey: string;
  weightedAmp: number;
  generation: number;
}

interface HitWindow {
  remaining: number;
  hits: BufferedHit[];
}

/**
 * Computes direct + method-of-images reflected wave origins for a wave (Spec Section 3).
 * Side walls sit at x = 0 and x = worldWidth (390 u).
 */
export function expandWaveImages(
  wave: Wave,
  worldWidth: number,
  reflectivity: number
): WaveImage[] {
  const images: WaveImage[] = [
    { imageIndex: 0, origin: wave.origin, ampMultiplier: 1.0 }
  ];
  if (wave.reflectionOrder >= 1 && reflectivity > 1e-6) {
    const twoW = 2 * worldWidth;
    images.push(
      { imageIndex: 1, origin: { x: -wave.origin.x, y: wave.origin.y }, ampMultiplier: reflectivity },
      {
        imageIndex: 2,
        origin: { x: twoW - wave.origin.x, y: wave.origin.y },
        ampMultiplier: reflectivity
      }
    );
    if (wave.reflectionOrder >= 2) {
      const refl2 = reflectivity * reflectivity;
      if (refl2 > 1e-6) {
        images.push(
          {
            imageIndex: 3,
            origin: { x: wave.origin.x - twoW, y: wave.origin.y },
            ampMultiplier: refl2
          },
          {
            imageIndex: 4,
            origin: { x: wave.origin.x + twoW, y: wave.origin.y },
            ampMultiplier: refl2
          }
        );
      }
    }
  }
  return images;
}

export class WaveSystem {
  private waves: Wave[] = [];
  private hitTriples = new Set<string>();
  private hitBuffers = new Map<number, HitWindow>();

  get activeWaves(): readonly Wave[] {
    return this.waves;
  }

  topWavesForRendering(limit: number, currentTick: number, dt: number): Wave[] {
    if (this.waves.length <= limit) return [...this.waves];
    return [...this.waves]
      .sort((a, b) => {
        const ampA = waveAmplitude(a, Math.max(0, (currentTick - a.birthTick) * dt));
        const ampB = waveAmplitude(b, Math.max(0, (currentTick - b.birthTick) * dt));
        return ampB - ampA;
      })
      .slice(0, limit);
  }

  spawnWave(
    origin: Vec2,
    rawA0: number,
    pitch: Pitch,
    sourceKind: SourceKind,
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    events: GameEvent[],
    dt: number,
    generation = 0,
    hops = 0
  ): Wave | null {
    const maxA0 = stats.value('bell.great.a0') * content.constants.waves.maxAmplitudeMultiplierOfBell;
    const clampedA0 = Math.min(Math.max(rawA0, 0), maxA0);
    if (!Number.isFinite(clampedA0) || clampedA0 < content.constants.waves.expireMinAmplitude) {
      return null;
    }

    const pIdx = pitchIndex(pitch);
    const speed =
      content.constants.waves.baseSpeed * (1 + content.constants.waves.pitchSpeedBonusPerIndex * pIdx);

    const reflectionOrder = stats.isUnlocked('feature.echo_order2')
      ? 2
      : stats.isUnlocked('feature.echo_order1')
        ? 1
        : 0;

    const wave: Wave = {
      id: state.nextWaveID,
      origin: { x: origin.x, y: origin.y },
      birthTick: state.tick,
      a0: clampedA0,
      decay: stats.value('wave.decay'),
      speed,
      pitch,
      generation,
      hops,
      sourceKind,
      reflectionOrder
    };
    state.nextWaveID += 1;

    const cap = content.constants.waves.maxActiveSimWaves;
    if (this.waves.length >= cap) {
      let lowestIdx = 0;
      let lowestAmp = Infinity;
      for (let i = 0; i < this.waves.length; i++) {
        const w = this.waves[i];
        const amp = waveAmplitude(w, Math.max(0, (state.tick - w.birthTick) * dt));
        if (amp < lowestAmp) {
          lowestAmp = amp;
          lowestIdx = i;
        }
      }
      this.waves.splice(lowestIdx, 1);
    }

    this.waves.push(wave);
    events.push({ type: 'waveSpawned', wave });
    return wave;
  }

  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    dt: number
  ): StrainApplication[] {
    const tick = state.tick;
    const windowDuration = stats.value('interference.window');
    const worldWidth = content.constants.world.width;
    const reflectivity = stats.value('wall.reflectivity');

    for (const wave of this.waves) {
      const prevAge = Math.max(0, (tick - wave.birthTick) * dt);
      const nextAge = Math.max(0, (tick + 1 - wave.birthTick) * dt);
      const rPrev = waveRadius(wave, prevAge);
      const rNow = waveRadius(wave, nextAge);
      const ampNow = waveAmplitude(wave, nextAge);
      const images = expandWaveImages(wave, worldWidth, reflectivity);

      for (const img of images) {
        const effAmp = ampNow * img.ampMultiplier;
        if (effAmp <= 1e-6) continue;

        for (const crystal of state.crystals) {
          if (!crystal.isAlive) continue;
          const dx = crystal.position.x - img.origin.x;
          const dy = crystal.position.y - img.origin.y;
          const dist = Math.hypot(dx, dy);
          if (!(rPrev < dist && dist <= rNow)) continue;

          const tripleKey = `${wave.id}:${img.imageIndex}:${crystal.socketID}`;
          if (this.hitTriples.has(tripleKey)) continue;
          this.hitTriples.add(tripleKey);

          const res = WaveSystem.resonance(wave.pitch, crystal.pitch, stats, content);
          const weightedAmp = effAmp * res;
          const waveKey = `${wave.id}:${img.imageIndex}`;

          let buf = this.hitBuffers.get(crystal.socketID);
          if (!buf) {
            buf = { remaining: windowDuration, hits: [] };
            this.hitBuffers.set(crystal.socketID, buf);
          }
          buf.hits.push({ waveKey, weightedAmp, generation: wave.generation });
        }
      }
    }

    const applications: StrainApplication[] = [];
    const gamma = stats.value('interference.gamma');

    const sortedIDs = [...this.hitBuffers.keys()].sort((a, b) => a - b);
    for (const crystalID of sortedIDs) {
      const buf = this.hitBuffers.get(crystalID);
      if (!buf) continue;
      buf.remaining -= dt;
      if (buf.remaining <= 1e-9) {
        const distinct = new Set(buf.hits.map((h) => h.waveKey));
        const k = distinct.size;
        let sum = 0;
        let maxGeneration = 0;
        for (const h of buf.hits) {
          sum += h.weightedAmp;
          if (h.generation > maxGeneration) maxGeneration = h.generation;
        }
        const strain = k > 0 ? sum * Math.pow(k, gamma - 1) : 0;
        if (strain > 0) {
          applications.push({ crystalID, k, strain, maxGeneration });
        }
        this.hitBuffers.delete(crystalID);
      }
    }

    return applications;
  }

  expireWaves(nextTick: number, content: ContentDB, dt: number): void {
    const minAmp = content.constants.waves.expireMinAmplitude;
    const maxRadius = content.constants.waves.expireMaxRadius;
    const surviving: Wave[] = [];
    const aliveIDs = new Set<number>();

    for (const w of this.waves) {
      const age = Math.max(0, (nextTick - w.birthTick) * dt);
      if (waveAmplitude(w, age) >= minAmp && waveRadius(w, age) <= maxRadius) {
        surviving.push(w);
        aliveIDs.add(w.id);
      }
    }

    if (surviving.length !== this.waves.length) {
      this.waves = surviving;
      for (const key of this.hitTriples) {
        const waveID = Number(key.slice(0, key.indexOf(':')));
        if (!aliveIDs.has(waveID)) {
          this.hitTriples.delete(key);
        }
      }
    }
  }

  static resonance(wavePitch: Pitch, crystalPitch: Pitch, stats: StatSheet, content: ContentDB): number {
    const delta = Math.abs(pitchIndex(wavePitch) - pitchIndex(crystalPitch));
    if (delta === 0) return content.crystals.resonanceTable[0] ?? 1.0;
    if (delta === 1) return stats.value('resonance.delta1');
    if (delta === 2) return stats.value('resonance.delta2');
    return content.crystals.resonanceTable[delta] ?? 0.02;
  }
}
