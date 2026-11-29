import { shardYieldMultiplier } from './humSystem';
import { isCrystalUnderMoss } from './mossSystem';
import type { StatSheet } from './statSheet';
import { unlockDiscovery } from './strikerSystem';
import type { ContentDB, CrystalState, GameEvent, GameState, Pitch, Vec2 } from './types';
import type { HollowBurst, StrainApplication } from './waveSystem';

export const SEAL_1_SOCKET_ID = 1000;
export const MAX_IMPLEMENTED_CHAMBER = 5;

export function sealSocketID(chamberIndex: number): number {
  return chamberIndex * 1000;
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

export function createSealCrystal(chamberIndex: number, content: ContentDB): CrystalState {
  const chamber = content.chambers.find((c) => c.index === chamberIndex);
  const sealHP = chamber?.sealHP ?? 2000;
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

export function createSeal1Crystal(content: ContentDB): CrystalState {
  return createSealCrystal(1, content);
}

export function seedChamberCrystals(chamberIndex: number, content: ContentDB): CrystalState[] {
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
  crystals.push(createSealCrystal(chamberIndex, content));
  return crystals;
}

export function seedChamber1Crystals(content: ContentDB): CrystalState[] {
  return seedChamberCrystals(1, content);
}

/**
 * Ensures all sockets and Seal geodes exist for every unlocked chamber up to MAX_IMPLEMENTED_CHAMBER.
 */
export function ensureUnlockedChamberCrystals(state: GameState, content: ContentDB): void {
  const maxChamber = Math.min(Math.max(state.unlockedChambers, 1), MAX_IMPLEMENTED_CHAMBER);
  const existingIDs = new Set(state.crystals.map((c) => c.socketID));

  for (let ch = 1; ch <= maxChamber; ch++) {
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
      const seal = createSealCrystal(ch, content);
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
  crystal.regrowTimer = content.constants.crystals.socketRegrowTime;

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
    crystal.kind === 'seal'
      ? (chamber?.sealRequiredK ?? archetype?.minRequiredK ?? 1)
      : (archetype?.minRequiredK ?? 1);

  if (hit.k < requiredK) {
    if (crystal.kind === 'seal') {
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
    crystal.regrowTimer = content.constants.crystals.socketRegrowTime;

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
