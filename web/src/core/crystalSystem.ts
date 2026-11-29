import { shardYieldMultiplier } from './humSystem';
import { isCrystalUnderMoss } from './mossSystem';
import type { StatSheet } from './statSheet';
import { unlockDiscovery } from './strikerSystem';
import type { BasePitch, ContentDB, CrystalState, GameEvent, GameState, Pitch, Vec2 } from './types';
import { PITCH_ORDER } from './types';
import type { HollowBurst, StrainApplication } from './waveSystem';

export const SEAL_1_SOCKET_ID = 1000;
export const LID_SOCKET_BASE = 6000;
export const MAX_IMPLEMENTED_CHAMBER = 6;

export function sealSocketID(chamberIndex: number): number {
  return chamberIndex * 1000;
}

export function lidBandSocketID(pitchIndexZeroBased: number): number {
  return LID_SOCKET_BASE + 1 + pitchIndexZeroBased;
}

export function recastHpScale(recastCount: number, content: ContentDB): number {
  if (recastCount <= 0) return 1.0;
  return Math.pow(content.constants.lid.recastHpMultiplier, recastCount);
}

export interface ShardDrop {
  position: Vec2;
  pitch: Pitch;
  amount: number;
}

export interface StrainOutcome {
  shardDrops: ShardDrop[];
  sympathySource?: {
    position: Vec2;
    pitch: Pitch;
    strain: number;
    maxGeneration: number;
  };
}

export function createSealCrystal(
  chamberIndex: number,
  content: ContentDB,
  recastCount = 0
): CrystalState {
  const chamber = content.chambers.find((c) => c.index === chamberIndex);
  const sealHP = (chamber?.sealHP ?? 2000) * recastHpScale(recastCount, content);
  const pitch = chamber?.pitch ?? 'quartz';
  return {
    socketID: sealSocketID(chamberIndex),
    chamberIndex,
    position: {
      x: content.constants.world.bellX,
      y: chamberIndex * content.constants.world.chamberHeight - 35
    },
    pitch,
    kind: 'seal',
    hp: sealHP,
    maxHP: sealHP,
    charge: 0,
    yieldAmount: 0,
    regrowTimer: 0,
    isAlive: true
  };
}

export function createLidBandCrystals(content: ContentDB, recastCount = 0): CrystalState[] {
  const chamber = content.chambers.find((c) => c.index === 6);
  const bandHP = (chamber?.sealHP ?? 20_000_000_000) * recastHpScale(recastCount, content);
  const centerX = content.constants.world.bellX;
  const spacing = content.constants.lid.bandSpacing;
  const y = 6 * content.constants.world.chamberHeight - 35;

  return PITCH_ORDER.map((pitch, idx) => ({
    socketID: lidBandSocketID(idx),
    chamberIndex: 6,
    position: {
      x: centerX + (idx - 2) * spacing,
      y
    },
    pitch,
    kind: 'lid' as const,
    hp: bandHP,
    maxHP: bandHP,
    charge: 0,
    yieldAmount: 0,
    regrowTimer: 0,
    isAlive: true
  }));
}

export function createSeal1Crystal(content: ContentDB, recastCount = 0): CrystalState {
  return createSealCrystal(1, content, recastCount);
}

export function seedChamberCrystals(
  chamberIndex: number,
  content: ContentDB,
  recastCount = 0
): CrystalState[] {
  if (chamberIndex === 6) {
    return createLidBandCrystals(content, recastCount);
  }
  const chamber = content.chambers.find((c) => c.index === chamberIndex);
  if (!chamber) return [];
  const crystals: CrystalState[] = chamber.sockets.map((socket) => ({
    socketID: socket.id,
    chamberIndex: chamber.index,
    position: { x: socket.x, y: socket.y },
    pitch: socket.pitch,
    kind: socket.kind,
    hp: chamber.plainCrystalHP,
    maxHP: chamber.plainCrystalHP,
    charge: 0,
    yieldAmount: chamber.plainShardYield,
    regrowTimer: 0,
    isAlive: true
  }));
  crystals.push(createSealCrystal(chamberIndex, content, recastCount));
  return crystals;
}

export function seedChamber1Crystals(content: ContentDB, recastCount = 0): CrystalState[] {
  return seedChamberCrystals(1, content, recastCount);
}

/**
 * Ensures all sockets, Seal geodes, and Chamber 6 Lid bands exist for every unlocked chamber.
 */
export function ensureUnlockedChamberCrystals(state: GameState, content: ContentDB): void {
  const maxChamber = Math.min(Math.max(state.unlockedChambers, 1), MAX_IMPLEMENTED_CHAMBER);
  const existingIDs = new Set(state.crystals.map((c) => c.socketID));
  const recasts = state.recastCount ?? 0;

  for (let ch = 1; ch <= maxChamber; ch++) {
    if (ch === 6) {
      const bands = createLidBandCrystals(content, recasts);
      for (const band of bands) {
        if (!existingIDs.has(band.socketID)) {
          if (state.lidBroken) {
            band.hp = 0;
            band.isAlive = false;
          }
          state.crystals.push(band);
          existingIDs.add(band.socketID);
        }
      }
      continue;
    }

    const chamber = content.chambers.find((c) => c.index === ch);
    if (!chamber) continue;

    for (const socket of chamber.sockets) {
      if (!existingIDs.has(socket.id)) {
        state.crystals.push({
          socketID: socket.id,
          chamberIndex: chamber.index,
          position: { x: socket.x, y: socket.y },
          pitch: socket.pitch,
          kind: socket.kind,
          hp: chamber.plainCrystalHP,
          maxHP: chamber.plainCrystalHP,
          charge: 0,
          yieldAmount: chamber.plainShardYield,
          regrowTimer: 0,
          isAlive: true
        });
        existingIDs.add(socket.id);
      }
    }

    const sID = sealSocketID(ch);
    if (!existingIDs.has(sID)) {
      const seal = createSealCrystal(ch, content, recasts);
      const stage = state.sealStages[ch] ?? 0;
      if (stage >= 5) {
        seal.hp = 0;
        seal.isAlive = false;
      }
      state.crystals.push(seal);
      existingIDs.add(sID);
    }
  }
}

export function ensureSeal1Crystal(state: GameState, content: ContentDB): void {
  ensureUnlockedChamberCrystals(state, content);
}

function effectiveSocketRegrowTime(stats: StatSheet, content: ContentDB): number {
  const mult = Math.max(stats.value('crystal.regrow_mult'), 0.1);
  return Math.max(
    content.constants.crystals.socketRegrowTime * mult,
    content.constants.crystals.minSocketRegrowTime
  );
}

/**
 * Completes a Hollow crystal burst: drops Verdigris shards, starts regrow, and emits events.
 */
export function handleHollowBurst(
  burst: HollowBurst,
  state: GameState,
  stats: StatSheet,
  content: ContentDB,
  events: GameEvent[]
): ShardDrop | null {
  const crystal = state.crystals.find((c) => c.socketID === burst.crystalID);
  if (!crystal) return null;

  crystal.isAlive = false;
  crystal.hp = 0;
  crystal.charge = 0;
  crystal.regrowTimer = effectiveSocketRegrowTime(stats, content);

  const humYieldMult = shardYieldMultiplier(state, stats);
  const totalYield = crystal.yieldAmount * humYieldMult;

  events.push({ type: 'hollowBurst', crystalID: crystal.socketID, a0: burst.a0 });
  events.push({
    type: 'crystalFractured',
    crystalID: crystal.socketID,
    pitch: crystal.pitch,
    yieldAmount: totalYield,
    k: 1
  });

  return {
    position: { x: crystal.position.x, y: crystal.position.y },
    pitch: crystal.pitch,
    amount: totalYield
  };
}

export function applyCrystalStrain(
  hit: StrainApplication,
  state: GameState,
  stats: StatSheet,
  content: ContentDB,
  events: GameEvent[]
): StrainOutcome {
  const outcome: StrainOutcome = { shardDrops: [] };
  const crystal = state.crystals.find((c) => c.socketID === hit.crystalID);
  if (!crystal || !crystal.isAlive) return outcome;

  const archetype = content.crystals.archetypes.find((a) => a.kind === crystal.kind);
  const chamber = content.chambers.find((c) => c.index === crystal.chamberIndex);
  const requiredK =
    crystal.kind === 'seal' || crystal.kind === 'lid'
      ? (chamber?.sealRequiredK ?? archetype?.minRequiredK ?? 1)
      : (archetype?.minRequiredK ?? 1);

  if (hit.k < requiredK) {
    if (crystal.kind === 'seal' || crystal.kind === 'lid') {
      events.push({ type: 'sealBlocked', chamber: crystal.chamberIndex, requiredK });
    } else if (crystal.kind === 'armored') {
      events.push({ type: 'crystalBlocked', crystalID: crystal.socketID, requiredK });
    }
    return outcome;
  }

  const strainMult = archetype?.strainMultiplier ?? 1.0;
  const effectiveStrain = hit.strain * strainMult;
  if (effectiveStrain <= 0) return outcome;

  crystal.hp = Math.max(0, crystal.hp - effectiveStrain);
  events.push({
    type: 'crystalHit',
    crystalID: crystal.socketID,
    k: hit.k,
    strain: effectiveStrain
  });

  if (crystal.kind === 'lid') {
    if (crystal.hp <= 1e-9) {
      crystal.hp = 0;
      crystal.isAlive = false;
      const lidBands = state.crystals.filter((c) => c.kind === 'lid');
      const brokenCount = lidBands.filter((c) => !c.isAlive).length;
      if (crystal.pitch !== 'sky') {
        events.push({
          type: 'lidBandBroken',
          pitch: crystal.pitch as BasePitch,
          brokenCount
        });
      }

      // All 5 bands must break within a single Crescendo (Spec Section 4)
      if (
        !state.lidBroken &&
        lidBands.length >= PITCH_ORDER.length &&
        brokenCount >= lidBands.length &&
        state.crescendoRemaining > 0
      ) {
        state.lidBroken = true;
        state.stats.totalLidBreaks += 1;
        const elapsed = state.stats.runElapsedSec;
        if (state.stats.fastestLidBreakSec === null || elapsed < state.stats.fastestLidBreakSec) {
          state.stats.fastestLidBreakSec = elapsed;
        }
        unlockDiscovery('discovery.lid_broken', state, events);
        events.push({ type: 'lidBroken', elapsedSec: elapsed });
      }
    }
    return outcome;
  }

  if (crystal.kind === 'seal') {
    const totalStages = archetype?.sealStages ?? 5;
    const dropRatio = archetype?.sealStageDropRatio ?? 0.04;
    const prevStage = state.sealStages[crystal.chamberIndex] ?? 0;
    const damageRatio = crystal.maxHP > 0 ? (crystal.maxHP - crystal.hp) / crystal.maxHP : 1;
    const targetStage =
      crystal.hp <= 1e-9
        ? totalStages
        : Math.min(totalStages, Math.floor(damageRatio * totalStages + 1e-9));

    for (let stage = prevStage + 1; stage <= targetStage; stage++) {
      state.sealStages[crystal.chamberIndex] = stage;
      events.push({ type: 'sealStage', chamber: crystal.chamberIndex, stage });

      const dropAmount = crystal.maxHP * dropRatio;
      if (dropAmount > 0) {
        outcome.shardDrops.push({
          position: { x: crystal.position.x, y: crystal.position.y - 24 },
          pitch: crystal.pitch,
          amount: dropAmount
        });
      }

      if (crystal.chamberIndex === 1 && stage === 1) {
        unlockDiscovery('discovery.polishing_rig', state, events);
      }

      if (stage >= totalStages) {
        crystal.isAlive = false;
        crystal.hp = 0;
        const nextChamber = crystal.chamberIndex + 1;
        state.unlockedChambers = Math.max(state.unlockedChambers, nextChamber);
        if (crystal.chamberIndex === 1) {
          unlockDiscovery('discovery.seal1_broken', state, events);
        } else if (crystal.chamberIndex === 2) {
          unlockDiscovery('discovery.seal2_broken', state, events);
        } else if (crystal.chamberIndex === 3) {
          unlockDiscovery('discovery.seal3_broken', state, events);
        } else if (crystal.chamberIndex === 4) {
          unlockDiscovery('discovery.seal4_broken', state, events);
        } else if (crystal.chamberIndex === 5) {
          unlockDiscovery('discovery.seal5_broken', state, events);
        }
        ensureUnlockedChamberCrystals(state, content);
      }
    }
    return outcome;
  }

  if (crystal.hp <= 1e-9) {
    crystal.isAlive = false;
    crystal.hp = 0;
    crystal.charge = 0;
    crystal.regrowTimer = effectiveSocketRegrowTime(stats, content);

    const humYieldMult = shardYieldMultiplier(state, stats);
    const totalYield = crystal.yieldAmount * humYieldMult;

    events.push({
      type: 'crystalFractured',
      crystalID: crystal.socketID,
      pitch: crystal.pitch,
      yieldAmount: totalYield,
      k: hit.k
    });

    if (hit.k >= 2) {
      unlockDiscovery('discovery.first_interference', state, events);
    }

    outcome.shardDrops.push({
      position: { x: crystal.position.x, y: crystal.position.y },
      pitch: crystal.pitch,
      amount: totalYield
    });

    if (archetype?.emitsSympathy) {
      outcome.sympathySource = {
        position: { x: crystal.position.x, y: crystal.position.y },
        pitch: crystal.pitch,
        strain: effectiveStrain,
        maxGeneration: hit.maxGeneration
      };
    }
  }

  return outcome;
}

export function stepCrystalRegrow(state: GameState, content: ContentDB, dt: number): void {
  const worldW = content.constants.world.width;
  const segH = content.constants.moss.segmentHeight;
  const hasMoss = state.mossSegments.length > 0;

  for (const crystal of state.crystals) {
    if (crystal.isAlive) continue;
    if (crystal.kind === 'seal' || crystal.kind === 'lid') continue;
    // Damper Moss (Spec Section 4): a socket under moss stops regrowing
    if (hasMoss && isCrystalUnderMoss(crystal, state.mossSegments, worldW, segH)) {
      continue;
    }
    crystal.regrowTimer -= dt;
    if (crystal.regrowTimer <= 1e-9) {
      crystal.isAlive = true;
      crystal.hp = crystal.maxHP;
      crystal.charge = 0;
      crystal.regrowTimer = 0;
    }
  }
}

/**
 * The Lid (Spec Section 4): outside Crescendo (if not all 5 bands broke during a single Crescendo),
 * damaged and broken bands regrow at 10% of maxHP per second.
 */
export function stepLidRegrow(state: GameState, content: ContentDB, dt: number): void {
  if (state.lidBroken || state.crescendoRemaining > 0) return;
  const lidArchetype = content.crystals.archetypes.find((a) => a.kind === 'lid');
  const rate = lidArchetype?.lidRegrowRatePerSecond ?? content.constants.lid.regrowRatePerSecond;

  for (const crystal of state.crystals) {
    if (crystal.kind !== 'lid') continue;
    if (crystal.hp < crystal.maxHP) {
      crystal.hp = Math.min(crystal.maxHP, crystal.hp + crystal.maxHP * rate * dt);
      if (crystal.hp > 0) {
        crystal.isAlive = true;
      }
    }
  }
}
