import { isWallSegmentMossy } from './mossSystem';
import type { StatSheet } from './statSheet';
import type {
  ContentDB,
  CrystalKind,
  GameEvent,
  GameState,
  Pitch,
  PrismWallsState,
  SourceKind,
  Vec2,
  Wave
} from './types';
import { PITCH_ORDER, pitchIndex, waveAmplitude, waveRadius } from './types';

export interface StrainApplication {
  crystalID: number;
  k: number;
  strain: number;
  maxGeneration: number;
}

export interface MirrorEmission {
  crystalID: number;
  position: Vec2;
  a0: number;
  pitch: Pitch;
  hops: number;
  generation: number;
}

export interface HollowBurst {
  crystalID: number;
  position: Vec2;
  a0: number;
}

export interface WaveStepResult {
  applications: StrainApplication[];
  mirrorEmissions: MirrorEmission[];
  hollowBursts: HollowBurst[];
}

export interface WaveImage {
  imageIndex: number;
  origin: Vec2;
  ampMultiplier: number;
  pitch: Pitch;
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

/** 1-indexed chamber containing world Y coordinate. */
export function chamberIndexForY(y: number, chamberHeight: number): number {
  if (y < 0) return 1;
  return Math.floor(y / chamberHeight) + 1;
}

/**
 * Computes aperture transmission factor between origin and target chambers (Spec Section 3 & 5.7).
 * Returns 0 if the target chamber is still sealed, or tau^(boundaries crossed) otherwise.
 * A wave emitted from a Pylon in `bypassBoundary` waives tau for that specific boundary.
 */
export function transmissionFactor(
  originChamber: number,
  targetChamber: number,
  unlockedChambers: number,
  tau: number,
  bypassBoundary?: number
): number {
  if (targetChamber > unlockedChambers) return 0;
  if (originChamber === targetChamber) return 1.0;

  const low = Math.min(originChamber, targetChamber);
  const high = Math.max(originChamber, targetChamber);
  let factor = 1.0;
  for (let b = low; b < high; b++) {
    if (b >= unlockedChambers) return 0;
    if (bypassBoundary === b) continue;
    factor *= tau;
  }
  return factor;
}

function shiftPitch(pitch: Pitch, delta: number, maxPitchIdx: number): Pitch {
  if (delta === 0 || pitch === 'sky') return pitch;
  const idx = pitchIndex(pitch);
  const clamped = Math.min(Math.max(idx + delta, 0), Math.min(maxPitchIdx, PITCH_ORDER.length - 1));
  return PITCH_ORDER[clamped] ?? pitch;
}

/**
 * Computes direct + method-of-images reflected wave origins for a wave (Spec Section 3 & 5.4).
 * Side walls sit at x = 0 and x = worldWidth (390 u).
 * Prism Wall toggles shift pitch +1 on reflections from the corresponding wall.
 */
export function expandWaveImages(
  wave: Wave,
  worldWidth: number,
  reflectivity: number,
  prismWalls?: PrismWallsState,
  maxPitchIdx = PITCH_ORDER.length - 1
): WaveImage[] {
  const images: WaveImage[] = [
    { imageIndex: 0, origin: wave.origin, ampMultiplier: 1.0, pitch: wave.pitch }
  ];
  if (wave.reflectionOrder >= 1 && reflectivity > 1e-6) {
    const twoW = 2 * worldWidth;
    const leftPitch = prismWalls?.left ? shiftPitch(wave.pitch, 1, maxPitchIdx) : wave.pitch;
    const rightPitch = prismWalls?.right ? shiftPitch(wave.pitch, 1, maxPitchIdx) : wave.pitch;

    images.push(
      {
        imageIndex: 1,
        origin: { x: -wave.origin.x, y: wave.origin.y },
        ampMultiplier: reflectivity,
        pitch: leftPitch
      },
      {
        imageIndex: 2,
        origin: { x: twoW - wave.origin.x, y: wave.origin.y },
        ampMultiplier: reflectivity,
        pitch: rightPitch
      }
    );
    if (wave.reflectionOrder >= 2) {
      const refl2 = reflectivity * reflectivity;
      if (refl2 > 1e-6) {
        const leftRightShift = (prismWalls?.left ? 1 : 0) + (prismWalls?.right ? 1 : 0);
        const order2Pitch =
          leftRightShift > 0 ? shiftPitch(wave.pitch, leftRightShift, maxPitchIdx) : wave.pitch;
        images.push(
          {
            imageIndex: 3,
            origin: { x: wave.origin.x - twoW, y: wave.origin.y },
            ampMultiplier: refl2,
            pitch: order2Pitch
          },
          {
            imageIndex: 4,
            origin: { x: wave.origin.x + twoW, y: wave.origin.y },
            ampMultiplier: refl2,
            pitch: order2Pitch
          }
        );
      }
    }
  }
  return images;
}

export class WaveSystem {
  private waves: Wave[] = [];
  private hitTriplesByWave = new Map<number, Set<number>>();
  private hitBuffers = new Map<number, HitWindow>();

  get activeWaves(): readonly Wave[] {
    return this.waves;
  }

  clear(): void {
    this.waves = [];
    this.hitTriplesByWave.clear();
    this.hitBuffers.clear();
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
    hops = 0,
    apertureBypassBoundary?: number
  ): Wave | null {
    const inCrescendo = state.crescendoRemaining > 0;
    const crescAmpMult = inCrescendo ? content.constants.hum.crescendoAmplitudeMultiplier : 1.0;
    const crescDecayMult = inCrescendo ? content.constants.hum.crescendoDecayMultiplier : 1.0;

    // During Crescendo, allow the per-wave clamp to scale with the Crescendo boost
    const maxA0 =
      stats.value('bell.great.a0') *
      content.constants.waves.maxAmplitudeMultiplierOfBell *
      crescAmpMult;
    const clampedA0 = Math.min(Math.max(rawA0 * crescAmpMult, 0), maxA0);
    if (!Number.isFinite(clampedA0) || clampedA0 < content.constants.waves.expireMinAmplitude) {
      return null;
    }

    const pIdx = pitchIndex(pitch);
    const speed =
      content.constants.waves.baseSpeed * (1 + content.constants.waves.pitchSpeedBonusPerIndex * pIdx);

    const hasMirroredVariant = state.activeVariants?.includes('mirrored_walls') ?? false;
    const baseReflectionOrder = stats.isUnlocked('feature.echo_order2')
      ? 2
      : stats.isUnlocked('feature.echo_order1')
        ? 1
        : 0;
    const reflectionOrder = hasMirroredVariant ? Math.max(baseReflectionOrder, 1) : baseReflectionOrder;

    const wave: Wave = {
      id: state.nextWaveID,
      origin: { x: origin.x, y: origin.y },
      birthTick: state.tick,
      a0: clampedA0,
      decay: stats.value('wave.decay') * crescDecayMult,
      speed,
      pitch,
      generation,
      hops,
      sourceKind,
      reflectionOrder,
      apertureBypassBoundary
    };
    state.nextWaveID += 1;

    const cap = content.constants.waves.maxActiveSimWaves;
    if (this.waves.length >= cap) {
      let lowestIdx = 0;
      let lowestScore = Infinity;
      for (let i = 0; i < this.waves.length; i++) {
        const w = this.waves[i];
        const amp = waveAmplitude(w, Math.max(0, (state.tick - w.birthTick) * dt));
        // Protect primary Bell & Pylon waves from being evicted by crystal sympathy storms during Crescendo
        const isPrimary =
          w.sourceKind === 'bell' || w.sourceKind === 'secondaryBell' || w.sourceKind === 'pylon';
        const score = isPrimary ? amp * 1000 : amp;
        if (score < lowestScore) {
          lowestScore = score;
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
  ): WaveStepResult {
    const tick = state.tick;
    const windowDuration = stats.value('interference.window');
    const worldWidth = content.constants.world.width;
    const chamberH = content.constants.world.chamberHeight;
    const tau = content.constants.waves.apertureTransmission;
    const hasMirroredVariant = state.activeVariants?.includes('mirrored_walls') ?? false;
    const reflectivity = hasMirroredVariant
      ? Math.max(stats.value('wall.reflectivity'), content.constants.recast.mirroredWallsMinReflectivity)
      : stats.value('wall.reflectivity');
    const directMult = hasMirroredVariant ? content.constants.recast.mirroredWallsDirectMultiplier : 1.0;
    const maxHops = Math.floor(stats.value('pylon.max_hops'));
    const maxUnlockedPitchIdx = Math.max(
      0,
      Math.min(state.unlockedChambers - 1, PITCH_ORDER.length - 1)
    );
    const mirrorArchetype = content.crystals.archetypes.find((a) => a.kind === 'mirror');
    const mirrorReemitMult = mirrorArchetype?.mirrorReemitMultiplier ?? 0.8;
    const hollowArchetype = content.crystals.archetypes.find((a) => a.kind === 'hollow');
    const hollowCapMult = hollowArchetype?.hollowCapacityMultiplier ?? 6.0;
    const hollowBurstMult = hollowArchetype?.hollowBurstMultiplier ?? 1.5;
    const mossSegHeight = content.constants.moss.segmentHeight;
    const hasMoss = state.mossSegments.length > 0;

    const mirrorEmissions: MirrorEmission[] = [];
    const hollowBursts: HollowBurst[] = [];

    // Pre-filter active unlocked crystals once per tick
    const activeCrystals = state.crystals.filter(
      (c) => c.isAlive && c.chamberIndex <= state.unlockedChambers
    );

    for (let wi = 0; wi < this.waves.length; wi++) {
      const wave = this.waves[wi];
      const prevAge = Math.max(0, (tick - wave.birthTick) * dt);
      const nextAge = Math.max(0, (tick + 1 - wave.birthTick) * dt);
      const rPrev = waveRadius(wave, prevAge);
      const rNow = waveRadius(wave, nextAge);
      const rPrevSq = rPrev * rPrev;
      const rNowSq = rNow * rNow;
      const ampNow = waveAmplitude(wave, nextAge);
      const images = expandWaveImages(
        wave,
        worldWidth,
        reflectivity,
        state.prismWalls,
        maxUnlockedPitchIdx
      );
      const originChamber = chamberIndexForY(wave.origin.y, chamberH);
      const waveOriginY = wave.origin.y;
      let waveHitSet = this.hitTriplesByWave.get(wave.id);

      for (let ii = 0; ii < images.length; ii++) {
        const img = images[ii];
        const variantAmpMult = img.imageIndex === 0 ? directMult : 1.0;
        const baseEffAmp = ampNow * img.ampMultiplier * variantAmpMult;
        if (baseEffAmp <= 1e-6) continue;
        const imgOriginX = img.origin.x;

        for (let ci = 0; ci < activeCrystals.length; ci++) {
          const crystal = activeCrystals[ci];
          const dy = crystal.position.y - waveOriginY;
          if (dy > rNow || dy < -rNow) continue;
          const dx = crystal.position.x - imgOriginX;
          if (dx > rNow || dx < -rNow) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq <= rPrevSq || distSq > rNowSq) continue;

          // Prevent a Mirror or Hollow crystal from immediately re-hitting itself on its own emission
          if ((wave.sourceKind === 'mirror' || wave.sourceKind === 'hollow') && distSq < 16 && nextAge < 0.05) {
            continue;
          }

          const packedKey = crystal.socketID * 8 + img.imageIndex;
          if (waveHitSet) {
            if (waveHitSet.has(packedKey)) continue;
            waveHitSet.add(packedKey);
          } else {
            waveHitSet = new Set<number>([packedKey]);
            this.hitTriplesByWave.set(wave.id, waveHitSet);
          }

          // Damper Moss (Spec Section 3 & 4): mossy wall segments have rho = 0
          if (
            hasMoss &&
            img.imageIndex > 0 &&
            WaveSystem.isImageBlockedByMoss(
              img,
              crystal.position,
              worldWidth,
              state.mossSegments,
              mossSegHeight
            )
          ) {
            continue;
          }

          const trans = transmissionFactor(
            originChamber,
            crystal.chamberIndex,
            state.unlockedChambers,
            tau,
            wave.apertureBypassBoundary
          );
          if (trans <= 0) continue;

          const effAmp = baseEffAmp * trans;
          if (effAmp <= 1e-6) continue;

          // Mirror crystal (Spec Section 4): immediately re-emits at 0.8x keeping incoming pitch, hops + 1;
          // only Cobalt (or Sky) waves deal strain (50% via archetype.strainMultiplier).
          if (crystal.kind === 'mirror') {
            if (wave.hops < maxHops) {
              const reemitA0 = effAmp * mirrorReemitMult;
              if (reemitA0 >= content.constants.waves.expireMinAmplitude) {
                mirrorEmissions.push({
                  crystalID: crystal.socketID,
                  position: { x: crystal.position.x, y: crystal.position.y },
                  a0: reemitA0,
                  pitch: img.pitch,
                  hops: wave.hops + 1,
                  generation: wave.generation
                });
              }
            }
            if (img.pitch !== 'cobalt' && img.pitch !== 'sky') {
              continue;
            }
          }

          const res = WaveSystem.resonance(img.pitch, crystal.pitch, stats, content, crystal.kind);
          if (res <= 0) continue;
          const weightedAmp = effAmp * res;

          // Hollow crystal (Spec Section 4): takes no strain; stores A x R as charge (cap 6x HP).
          // When full, bursts one Verdigris wave with a0 = 1.5x stored charge and splits open.
          if (crystal.kind === 'hollow') {
            const capacity = crystal.maxHP * hollowCapMult;
            crystal.charge += weightedAmp;
            if (crystal.charge >= capacity - 1e-9) {
              const stored = Math.max(crystal.charge, capacity);
              crystal.charge = capacity;
              hollowBursts.push({
                crystalID: crystal.socketID,
                position: { x: crystal.position.x, y: crystal.position.y },
                a0: stored * hollowBurstMult
              });
              // Mark dead immediately so additional hits this tick don't double-burst
              crystal.isAlive = false;
            }
            continue;
          }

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
    const gamma =
      stats.value('interference.gamma') +
      (state.crescendoRemaining > 0 ? content.constants.hum.crescendoGammaBonus : 0);
    const timbreGlobalMult = Math.max(stats.value('timbre.global_mult'), 1.0);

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
        const strain = k > 0 ? sum * Math.pow(k, gamma - 1) * timbreGlobalMult : 0;
        if (strain > 0) {
          applications.push({ crystalID, k, strain, maxGeneration });
        }
        this.hitBuffers.delete(crystalID);
      }
    }

    return { applications, mirrorEmissions, hollowBursts };
  }

  private static isImageBlockedByMoss(
    img: WaveImage,
    target: Vec2,
    worldWidth: number,
    mossSegments: readonly string[],
    segmentHeight: number
  ): boolean {
    const dx = target.x - img.origin.x;
    if (Math.abs(dx) < 1e-6) return false;
    const yAtX = (wallX: number): number => {
      const t = (wallX - img.origin.x) / dx;
      return img.origin.y + t * (target.y - img.origin.y);
    };

    if (img.imageIndex === 1) {
      return isWallSegmentMossy(mossSegments, 'left', yAtX(0), segmentHeight);
    }
    if (img.imageIndex === 2) {
      return isWallSegmentMossy(mossSegments, 'right', yAtX(worldWidth), segmentHeight);
    }
    if (img.imageIndex === 3) {
      return (
        isWallSegmentMossy(mossSegments, 'left', yAtX(0), segmentHeight) ||
        isWallSegmentMossy(mossSegments, 'right', yAtX(-worldWidth), segmentHeight)
      );
    }
    if (img.imageIndex === 4) {
      return (
        isWallSegmentMossy(mossSegments, 'right', yAtX(worldWidth), segmentHeight) ||
        isWallSegmentMossy(mossSegments, 'left', yAtX(2 * worldWidth), segmentHeight)
      );
    }
    return false;
  }

  expireWaves(nextTick: number, content: ContentDB, dt: number): void {
    const minAmp = content.constants.waves.expireMinAmplitude;
    const maxRadius = content.constants.waves.expireMaxRadius;
    const surviving: Wave[] = [];

    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      const age = Math.max(0, (nextTick - w.birthTick) * dt);
      if (waveAmplitude(w, age) >= minAmp && waveRadius(w, age) <= maxRadius) {
        surviving.push(w);
      } else {
        this.hitTriplesByWave.delete(w.id);
      }
    }

    if (surviving.length !== this.waves.length) {
      this.waves = surviving;
    }
  }

  static resonance(
    wavePitch: Pitch,
    crystalPitch: Pitch,
    stats: StatSheet,
    content: ContentDB,
    crystalKind?: CrystalKind
  ): number {
    // Sky pitch (post-Recast perk): resonates with every colour at R = 0.5 (Spec Section 7)
    if (wavePitch === 'sky' || crystalPitch === 'sky') {
      return content.constants.recast.skyResonance;
    }
    // The Lid (Spec Section 4): each band only takes strain from its own pitch
    if (crystalKind === 'lid') {
      return wavePitch === crystalPitch ? 1.0 : 0.0;
    }
    const delta = Math.abs(pitchIndex(wavePitch) - pitchIndex(crystalPitch));
    if (delta === 0) return content.crystals.resonanceTable[0] ?? 1.0;
    if (delta === 1) return stats.value('resonance.delta1');
    if (delta === 2) return stats.value('resonance.delta2');
    return content.crystals.resonanceTable[delta] ?? 0.02;
  }
}
