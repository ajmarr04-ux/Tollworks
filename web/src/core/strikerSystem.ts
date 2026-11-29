import type { StatSheet } from './statSheet';
import type { ConstantsDef, GameEvent, GameState } from './types';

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

export function strikerBeatProgress(state: GameState, stats: StatSheet): number {
  if (!stats.isUnlocked('feature.striker')) return 0;
  const interval = Math.max(stats.value('striker.interval'), 0.1);
  return Math.min(Math.max(1 - state.striker.beatTimer / interval, 0), 1);
}

/**
 * Ticks the Striker Arm beat timer. Returns true if an automatic bell strike should fire.
 */
export function tickStriker(
  state: GameState,
  stats: StatSheet,
  dt: number,
  events: GameEvent[]
): boolean {
  state.striker.timeSinceLastTouch += dt;
  if (!stats.isUnlocked('feature.striker')) return false;

  const interval = Math.max(stats.value('striker.interval'), 0.1);
  if (state.striker.beatTimer <= 0 && state.striker.timeSinceLastBeat === 0) {
    state.striker.beatTimer = interval;
  }

  state.striker.timeSinceLastBeat += dt;
  state.striker.beatTimer -= dt;

  if (state.striker.beatTimer <= 1e-9) {
    state.striker.beatTimer = interval;
    state.striker.timeSinceLastBeat = 0;
    events.push({ type: 'beat' });

    if (state.striker.beatConsumed) {
      state.striker.beatConsumed = false;
      return false;
    }
    return true;
  }
  return false;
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
  const nearUpcomingBeat = !state.striker.beatConsumed && state.striker.beatTimer <= windowSec;
  const nearRecentBeat =
    !state.striker.beatConsumed &&
    state.striker.timeSinceLastBeat > 0 &&
    state.striker.timeSinceLastBeat <= windowSec;

  if (nearUpcomingBeat || nearRecentBeat) {
    if (nearUpcomingBeat) {
      state.striker.beatConsumed = true;
    }
    state.humLevel = Math.min(1, state.humLevel + constants.striker.trueStrikeHumBonus);
    events.push({ type: 'trueStrike' });
    return stats.value('striker.true_strike_multiplier');
  }

  return 1.0;
}
