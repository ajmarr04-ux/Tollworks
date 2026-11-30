import type { StatSheet } from './statSheet';
import type { ConstantsDef, GameEvent, GameState } from './types';

const TRUE_STRIKE_CONSUMED_SENTINEL = 1000;

export function unlockDiscovery(id: string, state: GameState, events: GameEvent[]): void {
  if (!state.unlockedDiscoveries.includes(id)) {
    state.unlockedDiscoveries.push(id);
    events.push({ type: 'discovery', id });
  }
}

export function checkM1Discoveries(state: GameState, events: GameEvent[]): void {
  if (state.currencies.quartz >= 5 || state.lifetimeCurrencies.quartz >= 5) {
    unlockDiscovery('discovery.mite_burrow', state, events);
  }
  if (state.lifetimeCurrencies.quartz >= 40) {
    unlockDiscovery('discovery.striker_arm', state, events);
  }
}

export function effectiveStrikerInterval(
  state: GameState,
  stats: StatSheet,
  constants: ConstantsDef
): number {
  const base = Math.max(stats.value('striker.interval'), constants.striker.minInterval);
  if (
    stats.isUnlocked('feature.striker_tireless') &&
    state.striker.timeSinceLastTouch >= constants.striker.tirelessIdleSeconds
  ) {
    return Math.max(
      constants.striker.minInterval,
      base / constants.striker.tirelessTempoMultiplier
    );
  }
  return base;
}

export function strikerBeatProgress(
  state: GameState,
  stats: StatSheet,
  constants: ConstantsDef
): number {
  if (!stats.isUnlocked('feature.striker')) return 0;
  const interval = Math.max(effectiveStrikerInterval(state, stats, constants), 0.1);
  return Math.min(Math.max(1 - state.striker.beatTimer / interval, 0), 1);
}

/**
 * Ticks the Striker Arm beat timer. Returns true if an automatic bell strike should fire.
 */
export function tickStriker(
  state: GameState,
  stats: StatSheet,
  constants: ConstantsDef,
  dt: number,
  events: GameEvent[]
): boolean {
  state.striker.timeSinceLastTouch += dt;
  if (!stats.isUnlocked('feature.striker')) return false;

  const interval = Math.max(effectiveStrikerInterval(state, stats, constants), 0.1);
  if (state.striker.beatTimer <= 0 && state.striker.timeSinceLastBeat === 0) {
    state.striker.beatTimer = interval;
  }

  state.striker.timeSinceLastBeat = Math.min(
    state.striker.timeSinceLastBeat + dt,
    TRUE_STRIKE_CONSUMED_SENTINEL
  );
  state.striker.beatTimer -= dt;

  // Off-beat upgrade (Spec Section 5.3): second strike per cycle at player-set offset (0.1-0.9)
  let firedOffbeat = false;
  if (stats.isUnlocked('feature.striker_offbeat') && !state.striker.offbeatFiredThisCycle) {
    const offset = Math.min(Math.max(state.striker.offbeatOffset, 0.1), 0.9);
    const elapsedInCycle = interval - state.striker.beatTimer;
    if (elapsedInCycle >= offset * interval - 1e-9) {
      state.striker.offbeatFiredThisCycle = true;
      firedOffbeat = true;
    }
  }

  if (state.striker.beatTimer <= 1e-9) {
    state.striker.beatTimer = interval;
    state.striker.timeSinceLastBeat = 0;
    state.striker.offbeatFiredThisCycle = false;
    events.push({ type: 'beat' });

    if (state.striker.beatConsumed) {
      state.striker.beatConsumed = false;
      return firedOffbeat;
    }
    return true;
  }
  return firedOffbeat;
}

/**
 * Evaluates a manual bell strike for True Strike timing within ±trueStrikeWindow.
 * Returns the amplitude multiplier (base 3.0 on True Strike, 1.0 otherwise).
 */
export function evaluateManualStrike(
  state: GameState,
  stats: StatSheet,
  constants: ConstantsDef,
  events: GameEvent[]
): number {
  state.striker.timeSinceLastTouch = 0;
  if (!stats.isUnlocked('feature.striker')) return 1.0;

  const windowSec = stats.value('striker.true_strike_window');
  const nearUpcomingBeat =
    !state.striker.beatConsumed && state.striker.beatTimer <= windowSec + 1e-9;
  const nearRecentBeat =
    !state.striker.beatConsumed &&
    state.striker.timeSinceLastBeat > 0 &&
    state.striker.timeSinceLastBeat <= windowSec + 1e-9;

  if (nearUpcomingBeat || nearRecentBeat) {
    if (nearUpcomingBeat) {
      state.striker.beatConsumed = true;
    }
    // D-008: prevent double True Strike on the same beat
    state.striker.timeSinceLastBeat = TRUE_STRIKE_CONSUMED_SENTINEL;
    state.humLevel = Math.min(1, state.humLevel + constants.striker.trueStrikeHumBonus);
    // Encore (Spec Section 5.6): True Strike during Crescendo extends it by 0.25 s
    if (stats.isUnlocked('feature.crescendo_encore') && state.crescendoRemaining > 0) {
      state.crescendoRemaining += constants.hum.encoreExtensionSeconds;
    }
    events.push({ type: 'trueStrike' });
    return stats.value('striker.true_strike_multiplier');
  }

  return 1.0;
}

/**
 * Spec Section 9 ("Hold to ring"): returns true on the exact frame a held pointer in the
 * lower 25% of the screen should trigger a True Strike on the upcoming Striker beat.
 */
export function canTriggerHoldToRingTrueStrike(state: GameState, stats: StatSheet): boolean {
  if (!stats.isUnlocked('feature.striker')) return false;
  if (state.striker.beatConsumed) return false;
  const windowSec = stats.value('striker.true_strike_window');
  return state.striker.beatTimer > 0 && state.striker.beatTimer <= Math.min(windowSec, 0.05);
}
