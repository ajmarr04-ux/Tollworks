import type { StatSheet } from './statSheet';
import type {
  ContentDB,
  GameEvent,
  GameState,
  Pitch,
  Vec2,
  Wave
} from './types';
import { PITCH_ORDER, waveAmplitude, waveRadius } from './types';
import { chamberIndexForY, expandWaveImages, transmissionFactor } from './waveSystem';

export interface PylonEmissionRequest {
  pylonID: number;
  position: Vec2;
  a0: number;
  pitch: Pitch;
  hops: number;
  generation: number;
  apertureBypassBoundary?: number;
}

/**
 * Returns the chamber boundary index (1 for y=700, 2 for y=1400, etc.) if the position
 * lies inside an open central aperture band, or undefined otherwise.
 */
export function apertureBoundaryForPosition(
  pos: Vec2,
  state: GameState,
  content: ContentDB
): number | undefined {
  const world = content.constants.world;
  const halfAp = world.apertureWidth * 0.5;
  const bandH = content.constants.pylons.apertureBandHalfHeight;
  if (Math.abs(pos.x - world.bellX) > halfAp) return undefined;

  for (let b = 1; b < state.unlockedChambers; b++) {
    const boundaryY = b * world.chamberHeight;
    if (Math.abs(pos.y - boundaryY) <= bandH) {
      return b;
    }
  }
  return undefined;
}

/**
 * Validates whether a Pylon can be placed at `pos` (inside unlocked cavern, outside walls,
 * crystals, seals, bell, and other Pylons).
 */
export function isValidPylonPosition(
  pos: Vec2,
  pylonID: number,
  state: GameState,
  content: ContentDB
): boolean {
  const world = content.constants.world;
  const maxY = state.unlockedChambers * world.chamberHeight - 40;
  const marginX = 28;
  if (
    !Number.isFinite(pos.x) ||
    !Number.isFinite(pos.y) ||
    pos.x < marginX ||
    pos.x > world.width - marginX ||
    pos.y < 60 ||
    pos.y > maxY
  ) {
    return false;
  }

  // Keep clear of the Great Bell
  if (Math.hypot(pos.x - world.bellX, pos.y - 30) < 70) {
    return false;
  }

  // Keep clear of solid ceiling dividers outside the central 120u aperture
  const halfAp = world.apertureWidth * 0.5;
  for (let b = 1; b < state.unlockedChambers; b++) {
    const boundaryY = b * world.chamberHeight;
    if (Math.abs(pos.y - boundaryY) < 22 && Math.abs(pos.x - world.bellX) > halfAp - 10) {
      return false;
    }
  }

  // Keep clear of crystals & living seals
  for (const crystal of state.crystals) {
    if (crystal.chamberIndex > state.unlockedChambers) continue;
    if (crystal.kind === 'seal' && !crystal.isAlive) continue;
    const minDist = crystal.kind === 'seal' ? 76 : 36;
    if (Math.hypot(pos.x - crystal.position.x, pos.y - crystal.position.y) < minDist) {
      return false;
    }
  }

  // Keep clear of other Pylons
  for (const other of state.pylons) {
    if (other.id === pylonID) continue;
    if (Math.hypot(pos.x - other.position.x, pos.y - other.position.y) < 34) {
      return false;
    }
  }

  return true;
}

/**
 * Ensures `state.pylons.length` matches `stats.value('pylon.count')`, auto-placing newly
 * purchased Pylons in open, immediately useful positions (first near the Chamber 2->3 aperture).
 */
export function syncPylonCount(state: GameState, stats: StatSheet, content: ContentDB): void {
  const target = Math.max(0, Math.floor(stats.value('pylon.count')));
  const defaultCandidates: Vec2[] = [
    { x: 195, y: 1400 }, // Chamber 2 -> 3 aperture
    { x: 195, y: 700 },  // Chamber 1 -> 2 aperture
    { x: 130, y: 1620 },
    { x: 260, y: 1740 },
    { x: 130, y: 1050 },
    { x: 260, y: 1220 },
    { x: 195, y: 1860 },
    { x: 195, y: 420 }
  ];

  while (state.pylons.length < target) {
    const idx = state.pylons.length;
    const id = idx + 1;
    const saved = state.savedPylonLayout?.[idx];
    let chosen: Vec2 = { x: 195, y: 360 };
    if (saved && isValidPylonPosition(saved.position, id, state, content)) {
      chosen = { x: saved.position.x, y: saved.position.y };
    } else {
      for (const cand of defaultCandidates) {
        if (isValidPylonPosition(cand, id, state, content)) {
          chosen = { x: cand.x, y: cand.y };
          break;
        }
      }
    }
    const delay =
      saved && stats.isUnlocked('feature.pylon_delay_dial')
        ? Math.min(Math.max(saved.delay, content.constants.pylons.minDelay), content.constants.pylons.maxDelay)
        : content.constants.pylons.baseDelay;
    const outputPitch =
      saved && stats.isUnlocked('feature.pylon_transposer') ? saved.outputPitch : null;
    state.pylons.push({
      id,
      position: chosen,
      delay,
      outputPitch,
      refractoryRemaining: 0,
      pendingEmissions: []
    });
  }

  if (state.pylons.length > target) {
    state.pylons.length = target;
  }
}

export function placePylon(
  state: GameState,
  content: ContentDB,
  id: number,
  at: Vec2
): boolean {
  const pylon = state.pylons.find((p) => p.id === id);
  if (!pylon) return false;
  if (!isValidPylonPosition(at, id, state, content)) return false;
  pylon.position = { x: at.x, y: at.y };
  return true;
}

export function configurePylon(
  state: GameState,
  stats: StatSheet,
  content: ContentDB,
  id: number,
  delay?: number,
  pitch?: Pitch | null
): void {
  const pylon = state.pylons.find((p) => p.id === id);
  if (!pylon) return;

  if (delay !== undefined && stats.isUnlocked('feature.pylon_delay_dial') && Number.isFinite(delay)) {
    const cfg = content.constants.pylons;
    pylon.delay = Math.min(Math.max(delay, cfg.minDelay), cfg.maxDelay);
  }

  if (pitch !== undefined && stats.isUnlocked('feature.pylon_transposer')) {
    if (pitch === null) {
      pylon.outputPitch = null;
    } else if (pitch === 'sky') {
      if (stats.isUnlocked('feature.sky_pitch')) {
        pylon.outputPitch = 'sky';
      }
    } else if (PITCH_ORDER.indexOf(pitch) < state.unlockedChambers) {
      pylon.outputPitch = pitch;
    }
  }
}

export class PylonSystem {
  private absorbedTriples = new Set<string>();

  clear(): void {
    this.absorbedTriples.clear();
  }

  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): PylonEmissionRequest[] {
    if (state.pylons.length === 0) return [];

    const tick = state.tick;
    const worldW = content.constants.world.width;
    const chamberH = content.constants.world.chamberHeight;
    const reflectivity = stats.value('wall.reflectivity');
    const refractoryPeriod = content.constants.waves.pylonRefractoryPeriod;
    const gain = stats.value('pylon.gain');
    const maxHops = Math.floor(stats.value('pylon.max_hops'));
    const maxUnlockedPitchIdx = Math.max(0, Math.min(state.unlockedChambers - 1, PITCH_ORDER.length - 1));

    // 1. Tick refractory timers and flush due pending emissions
    const emissions: PylonEmissionRequest[] = [];
    for (const pylon of state.pylons) {
      if (pylon.refractoryRemaining > 0) {
        pylon.refractoryRemaining = Math.max(0, pylon.refractoryRemaining - dt);
      }

      if (pylon.pendingEmissions.length > 0) {
        const remainingQueue = [];
        for (const pending of pylon.pendingEmissions) {
          pending.remaining -= dt;
          if (pending.remaining <= 1e-9) {
            const bypass = apertureBoundaryForPosition(pylon.position, state, content);
            emissions.push({
              pylonID: pylon.id,
              position: { x: pylon.position.x, y: pylon.position.y },
              a0: pending.a0,
              pitch: pending.pitch,
              hops: pending.hops,
              generation: pending.generation,
              apertureBypassBoundary: bypass
            });
            events.push({ type: 'pylonRelayed', pylonID: pylon.id, pitch: pending.pitch });
          } else {
            remainingQueue.push(pending);
          }
        }
        pylon.pendingEmissions = remainingQueue;
      }
    }

    // 2. Detect wave fronts crossing Pylons
    const aliveWaveIDs = new Set<number>();
    for (const wave of activeWaves) {
      aliveWaveIDs.add(wave.id);
      const prevAge = Math.max(0, (tick - wave.birthTick) * dt);
      const nextAge = Math.max(0, (tick + 1 - wave.birthTick) * dt);
      const rPrev = waveRadius(wave, prevAge);
      const rNow = waveRadius(wave, nextAge);
      const ampNow = waveAmplitude(wave, nextAge);
      const images = expandWaveImages(
        wave,
        worldW,
        reflectivity,
        state.prismWalls,
        maxUnlockedPitchIdx
      );
      const originChamber = chamberIndexForY(wave.origin.y, chamberH);

      for (const img of images) {
        const baseEffAmp = ampNow * img.ampMultiplier;
        if (baseEffAmp <= 1e-6) continue;

        for (const pylon of state.pylons) {
          const dx = pylon.position.x - img.origin.x;
          const dy = pylon.position.y - img.origin.y;
          if (Math.abs(dx) > rNow || Math.abs(dy) > rNow) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq <= rPrev * rPrev || distSq > rNow * rNow) continue;

          // Prevent a Pylon from immediately re-absorbing its own newly spawned wave
          if (wave.sourceKind === 'pylon' && distSq < 16 && nextAge < 0.05) continue;

          const tripleKey = `${wave.id}:${img.imageIndex}:${pylon.id}`;
          if (this.absorbedTriples.has(tripleKey)) continue;
          this.absorbedTriples.add(tripleKey);

          const targetChamber = chamberIndexForY(pylon.position.y, chamberH);
          const trans = transmissionFactor(
            originChamber,
            targetChamber,
            state.unlockedChambers,
            content.constants.waves.apertureTransmission,
            wave.apertureBypassBoundary
          );
          if (trans <= 0) continue;

          if (pylon.refractoryRemaining > 1e-9) continue;

          // Spec Section 3 Hard Limits: at H_max, Pylon absorbs without re-emitting
          if (wave.hops >= maxHops) {
            pylon.refractoryRemaining = refractoryPeriod;
            continue;
          }

          const relayedA0 = baseEffAmp * trans * gain;
          if (!Number.isFinite(relayedA0) || relayedA0 < content.constants.waves.expireMinAmplitude) {
            continue;
          }

          pylon.refractoryRemaining = refractoryPeriod;
          pylon.pendingEmissions.push({
            remaining: pylon.delay,
            a0: relayedA0,
            pitch: pylon.outputPitch ?? img.pitch,
            hops: wave.hops + 1,
            generation: wave.generation
          });
        }
      }
    }

    // Prune expired wave keys
    for (const key of this.absorbedTriples) {
      const waveID = Number(key.slice(0, key.indexOf(':')));
      if (!aliveWaveIDs.has(waveID)) {
        this.absorbedTriples.delete(key);
      }
    }

    return emissions;
  }
}
