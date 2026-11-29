import type { SplitMix64 } from './rng';
import type { StatSheet } from './statSheet';
import { unlockDiscovery } from './strikerSystem';
import type { ContentDB, CrystalState, GameEvent, GameState } from './types';

export type WallSide = 'left' | 'right';

export interface ParsedMossSegment {
  side: WallSide;
  index: number;
}

export function mossKey(side: WallSide, index: number): string {
  return `${side}:${index}`;
}

export function parseMossKey(key: string): ParsedMossSegment | null {
  const sep = key.indexOf(':');
  if (sep <= 0) return null;
  const side = key.slice(0, sep);
  if (side !== 'left' && side !== 'right') return null;
  const index = Number(key.slice(sep + 1));
  if (!Number.isInteger(index) || index < 0) return null;
  return { side, index };
}

export function mossSegmentIndexForY(y: number, segmentHeight: number): number {
  return Math.max(0, Math.floor(y / segmentHeight));
}

export function isWallSegmentMossy(
  mossSegments: readonly string[],
  side: WallSide,
  y: number,
  segmentHeight: number
): boolean {
  if (mossSegments.length === 0) return false;
  const key = mossKey(side, mossSegmentIndexForY(y, segmentHeight));
  return mossSegments.includes(key);
}

export function isCrystalUnderMoss(
  crystal: CrystalState,
  mossSegments: readonly string[],
  worldWidth: number,
  segmentHeight: number
): boolean {
  if (mossSegments.length === 0) return false;
  if (crystal.kind === 'seal' || crystal.kind === 'lid') return false;
  const side: WallSide = crystal.position.x < worldWidth * 0.5 ? 'left' : 'right';
  return isWallSegmentMossy(mossSegments, side, crystal.position.y, segmentHeight);
}

/**
 * Damper Moss hazard system (Spec Section 4 & 5.8).
 * Grows from 3 seed points in Chamber 4 along 40-unit wall segments,
 * spreading to adjacent segments every spreadInterval (slowed by Moss Ward & Lacquer).
 */
export class MossSystem {
  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    rng: SplitMix64,
    dt: number,
    events: GameEvent[]
  ): void {
    const wanderingMoss = state.activeVariants?.includes('wandering_moss') ?? false;
    if (!wanderingMoss && state.unlockedChambers < 4) return;

    const cfg = content.constants.moss;
    const chamberH = content.constants.world.chamberHeight;
    const maxSegIndex = Math.max(0, Math.floor((state.unlockedChambers * chamberH) / cfg.segmentHeight) - 1);

    // Seed initial points upon reaching Chamber 4 (or immediately in Chamber 1 under wandering_moss)
    if (!state.mossSeeded) {
      state.mossSeeded = true;
      const seeded = new Set<string>(state.mossSegments);
      if (wanderingMoss && state.unlockedChambers < 4) {
        const idx = Math.min(8, maxSegIndex);
        seeded.add(mossKey('left', idx));
      } else {
        for (const s of cfg.seedSegments) {
          if (s.index <= maxSegIndex) {
            seeded.add(mossKey(s.side, s.index));
          }
        }
      }
      state.mossSegments = [...seeded].sort();
      state.mossSpreadTimer = cfg.initialSpreadDelay;
      return;
    }

    // Effective spread rate: Moss-proof Lacquer slows spreading onto polished walls by 50% per level
    const polished = stats.isUnlocked('feature.echo_order1');
    const lacquerLevel = polished ? Math.max(0, Math.floor(stats.value('moss.lacquer_level'))) : 0;
    const speedFactor = lacquerLevel > 0 ? Math.pow(cfg.lacquerSlowMultiplier, lacquerLevel) : 1.0;

    state.mossSpreadTimer -= dt * speedFactor;
    if (state.mossSpreadTimer > 1e-9) return;

    const spreadInterval = Math.max(stats.value('moss.spread_interval'), cfg.baseSpreadInterval);
    state.mossSpreadTimer = spreadInterval;

    // If all moss was cleared by Scrapers, re-seed one Chamber 4 seed point so Lichen stays renewable
    if (state.mossSegments.length === 0) {
      const seedIdx = rng.nextInt(cfg.seedSegments.length);
      const seed = cfg.seedSegments[seedIdx];
      if (seed) {
        const key = mossKey(seed.side, Math.min(seed.index, maxSegIndex));
        state.mossSegments.push(key);
        unlockDiscovery('discovery.first_moss', state, events);
        events.push({ type: 'mossSpread', segment: key });
      }
      return;
    }

    // Collect all valid un-mossed adjacent segments (can creep into chambers above & below)
    const activeSet = new Set<string>(state.mossSegments);
    const candidates: string[] = [];
    const candidateSet = new Set<string>();

    for (const key of state.mossSegments) {
      const parsed = parseMossKey(key);
      if (!parsed) continue;
      for (const delta of [-1, 1]) {
        const nextIdx = parsed.index + delta;
        if (nextIdx < 0 || nextIdx > maxSegIndex) continue;
        const candKey = mossKey(parsed.side, nextIdx);
        if (!activeSet.has(candKey) && !candidateSet.has(candKey)) {
          candidateSet.add(candKey);
          candidates.push(candKey);
        }
      }
    }

    if (candidates.length === 0) return;

    candidates.sort();
    const chosen = candidates[rng.nextInt(candidates.length)];
    state.mossSegments.push(chosen);
    state.mossSegments.sort();
    unlockDiscovery('discovery.first_moss', state, events);
    events.push({ type: 'mossSpread', segment: chosen });
  }
}
