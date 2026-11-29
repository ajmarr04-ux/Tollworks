import { binTotalValue, computePileDampeningAt } from './shardSystem';
import type { StatSheet } from './statSheet';
import { unlockDiscovery } from './strikerSystem';
import type {
  BasePitch,
  BuyCount,
  ContentDB,
  ForgeState,
  GameEvent,
  GameState,
  SecondaryBellState
} from './types';
import { canAfford, PITCH_ORDER } from './types';

export function createDefaultForgeState(): ForgeState {
  return {
    smeltPitchA: 'quartz',
    smeltPitchB: 'amber',
    smeltQueue: 0,
    smeltProgress: 0,
    autoSmelt: false
  };
}

export function syncSecondaryBells(
  state: GameState,
  stats: StatSheet,
  content: ContentDB
): void {
  const sockets = content.constants.forge.secondarySockets;
  const target = Math.min(
    Math.max(0, Math.floor(stats.value('forge.secondary_bells'))),
    sockets.length
  );

  for (let i = 0; i < target; i++) {
    const sock = sockets[i];
    if (!state.secondaryBells.some((b) => b.id === sock.id)) {
      const maxPitchIdx = Math.max(0, Math.min(state.unlockedChambers - 1, PITCH_ORDER.length - 1));
      const defaultIdx = PITCH_ORDER.indexOf(sock.defaultPitch);
      const initialPitch =
        defaultIdx >= 0 && defaultIdx <= maxPitchIdx
          ? sock.defaultPitch
          : (PITCH_ORDER[Math.min(i + 1, maxPitchIdx)] ?? 'quartz');
      state.secondaryBells.push({
        id: sock.id,
        position: { x: sock.x, y: sock.y },
        pitch: initialPitch,
        retuneDullRemaining: 0,
        ledgeID: sock.ledgeID
      });
    }
  }

  if (state.secondaryBells.length > target) {
    state.secondaryBells.length = target;
  }
}

export function setSmeltRecipe(state: GameState, pitchA: BasePitch, pitchB: BasePitch): void {
  if (pitchA === pitchB) return;
  const maxPitchIdx = Math.max(0, Math.min(state.unlockedChambers - 1, PITCH_ORDER.length - 1));
  const idxA = PITCH_ORDER.indexOf(pitchA);
  const idxB = PITCH_ORDER.indexOf(pitchB);
  if (idxA < 0 || idxA > maxPitchIdx || idxB < 0 || idxB > maxPitchIdx) return;
  state.forge.smeltPitchA = pitchA;
  state.forge.smeltPitchB = pitchB;
}

export function queueSmelt(state: GameState, content: ContentDB, count: BuyCount): number {
  if (state.unlockedChambers < 4) return 0;
  const { smeltPitchA, smeltPitchB } = state.forge;
  if (smeltPitchA === smeltPitchB) return 0;

  const perColor = content.constants.forge.smeltInputPerColor;
  const balA = state.currencies[smeltPitchA] ?? 0;
  const balB = state.currencies[smeltPitchB] ?? 0;
  const maxAffordable = Math.floor(Math.min(balA, balB) * (1 + 1e-9) / perColor);
  if (maxAffordable <= 0) return 0;

  const desired =
    count === 'one' ? 1 : count === 'ten' ? Math.min(10, maxAffordable) : maxAffordable;
  const actual = Math.min(desired, maxAffordable);
  if (actual <= 0) return 0;

  const cost = actual * perColor;
  if (!canAfford(cost, balA) || !canAfford(cost, balB)) return 0;

  state.currencies[smeltPitchA] = Math.max(0, balA - cost);
  state.currencies[smeltPitchB] = Math.max(0, balB - cost);
  state.forge.smeltQueue += actual;
  return actual;
}

export function computeSecondaryBellDampening(
  bell: SecondaryBellState,
  state: GameState,
  stats: StatSheet,
  content: ContentDB
): number {
  if (bell.ledgeID !== undefined) {
    const bin = state.ledgePiles[bell.ledgeID];
    const pileValue = bin ? binTotalValue(bin) : 0;
    const k = Math.max(stats.value('pile.dampening_k'), 1e-6);
    return 1 / (1 + pileValue / k);
  }
  return computePileDampeningAt(state.floorHeightmap, bell.position.x, stats, content.constants);
}

export function computeSecondaryBellA0(
  bell: SecondaryBellState,
  state: GameState,
  stats: StatSheet,
  content: ContentDB
): number {
  const baseRatio = content.constants.forge.secondaryBellBaseRatio;
  const brightMult = Math.max(stats.value('bell.secondary.a0_mult'), 1.0);
  const dullMult =
    bell.retuneDullRemaining > 0 ? content.constants.tuning.retuneDullMultiplier : 1.0;
  const dampening = computeSecondaryBellDampening(bell, state, stats, content);
  return stats.value('bell.great.a0') * baseRatio * brightMult * dampening * dullMult;
}

/**
 * Forge smelting queue & secondary bell retune timers (Spec Section 5.9).
 */
export class ForgeSystem {
  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    dt: number,
    events: GameEvent[]
  ): void {
    for (const bell of state.secondaryBells) {
      if (bell.retuneDullRemaining > 0) {
        bell.retuneDullRemaining = Math.max(0, bell.retuneDullRemaining - dt);
      }
    }

    if (state.unlockedChambers < 4) return;

    // Optional auto-smelt keeps 1 ingot queued whenever affordable
    if (state.forge.autoSmelt && state.forge.smeltQueue <= 0) {
      queueSmelt(state, content, 'one');
    }

    if (state.forge.smeltQueue <= 0) {
      state.forge.smeltProgress = 0;
      return;
    }

    const rate = Math.max(stats.value('forge.smelt_rate'), 1.0);
    const duration = Math.max(content.constants.forge.baseSmeltDuration, 0.1);
    state.forge.smeltProgress += (dt * rate) / duration;

    let completed = 0;
    while (state.forge.smeltProgress >= 1 - 1e-9 && state.forge.smeltQueue > 0) {
      state.forge.smeltProgress = Math.max(0, state.forge.smeltProgress - 1);
      state.forge.smeltQueue -= 1;
      completed += 1;
    }

    if (state.forge.smeltQueue <= 0) {
      state.forge.smeltProgress = 0;
    }

    if (completed > 0) {
      state.currencies.alloy = (state.currencies.alloy ?? 0) + completed;
      state.lifetimeCurrencies.alloy = (state.lifetimeCurrencies.alloy ?? 0) + completed;
      state.runLifetimeCurrencies.alloy = (state.runLifetimeCurrencies.alloy ?? 0) + completed;
      unlockDiscovery('discovery.first_smelt', state, events);
      events.push({ type: 'alloySmelted', amount: completed });
    }
  }
}
