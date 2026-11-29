import { createZeroBasePitchRecord } from './recastSystem';
import type { StatSheet } from './statSheet';
import type {
  BasePitch,
  ContentDB,
  GameEvent,
  GameState,
  OfflineProgressReport
} from './types';
import { PITCH_ORDER } from './types';

interface BankedSample {
  tick: number;
  pitch: BasePitch;
  amount: number;
  isIdle: boolean;
}

/**
 * Tracks a rolling 300 s shard-banking window (Spec Section 11) so offline progress
 * pays out accurately from idle play (or 0.4x active fallback if no 60 s idle sample exists).
 */
export class OfflineRateTracker {
  private samples: BankedSample[] = [];
  private idleTicksInWindow = 0;
  private activeTicksInWindow = 0;

  clear(): void {
    this.samples = [];
    this.idleTicksInWindow = 0;
    this.activeTicksInWindow = 0;
  }

  recordTick(
    state: GameState,
    content: ContentDB,
    events: readonly GameEvent[],
    tickRate = 60
  ): void {
    const cfg = content.constants.offline;
    const isIdle = state.striker.timeSinceLastTouch >= cfg.idleThresholdSeconds;
    const windowTicks = Math.round(cfg.rollingWindowSeconds * tickRate);

    if (isIdle) {
      this.idleTicksInWindow = Math.min(this.idleTicksInWindow + 1, windowTicks);
    } else {
      this.activeTicksInWindow = Math.min(this.activeTicksInWindow + 1, windowTicks);
    }

    for (const ev of events) {
      if (ev.type === 'shardsBanked' && ev.pitch !== 'sky' && ev.amount > 0) {
        this.samples.push({
          tick: state.tick,
          pitch: ev.pitch,
          amount: ev.amount,
          isIdle
        });
      }
    }

    const cutoff = state.tick - windowTicks;
    if (this.samples.length > 0 && this.samples[0].tick < cutoff) {
      let i = 0;
      while (i < this.samples.length && this.samples[i].tick < cutoff) i++;
      this.samples.splice(0, i);
    }

    // Refresh persisted idleRatesByPitch once per simulated second
    if (state.tick % tickRate === 0 && state.tick > 0) {
      const idleSums = createZeroBasePitchRecord();
      const allSums = createZeroBasePitchRecord();
      let idleTotal = 0;
      for (const s of this.samples) {
        allSums[s.pitch] += s.amount;
        if (s.isIdle) {
          idleSums[s.pitch] += s.amount;
          idleTotal += s.amount;
        }
      }

      const idleWindowSec = Math.max(this.idleTicksInWindow / tickRate, 1);
      const totalWindowSec = Math.min(
        Math.max(state.tick / tickRate, 1),
        cfg.rollingWindowSeconds
      );

      if (this.idleTicksInWindow >= tickRate * 10 && idleTotal > 0) {
        for (const p of PITCH_ORDER) {
          state.idleRatesByPitch[p] = idleSums[p] / idleWindowSec;
        }
      } else {
        for (const p of PITCH_ORDER) {
          const fallbackRate = (allSums[p] / totalWindowSec) * cfg.fallbackRateMultiplier;
          if (fallbackRate > 0) {
            state.idleRatesByPitch[p] = fallbackRate;
          }
        }
      }
    }
  }
}

/**
 * Applies clamped offline earnings (Spec Section 11):
 * - elapsed = clamp(elapsedSeconds, 0, 12 h)
 * - efficiency = 0.5 base, 1.0 with Echoing Sleep Timbre perk
 * - Never advances seals, crystals, moss, or Hum.
 */
export function applyOfflineProgress(
  state: GameState,
  stats: StatSheet,
  content: ContentDB,
  elapsedSeconds: number,
  events?: GameEvent[]
): OfflineProgressReport {
  const cap = content.constants.offline.capSeconds;
  const safeElapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  const clampedSeconds = Math.min(safeElapsed, cap);
  const efficiency = Math.min(Math.max(stats.value('offline.efficiency'), 0), 1.0);

  const earnings = createZeroBasePitchRecord();
  let totalShards = 0;

  if (clampedSeconds > 0 && efficiency > 0) {
    for (const pitch of PITCH_ORDER) {
      const rate = state.idleRatesByPitch?.[pitch] ?? 0;
      if (rate > 0 && Number.isFinite(rate)) {
        const earned = rate * clampedSeconds * efficiency;
        if (earned > 0 && Number.isFinite(earned)) {
          earnings[pitch] = earned;
          totalShards += earned;
          state.currencies[pitch] = (state.currencies[pitch] ?? 0) + earned;
          state.lifetimeCurrencies[pitch] = (state.lifetimeCurrencies[pitch] ?? 0) + earned;
          state.runLifetimeCurrencies[pitch] = (state.runLifetimeCurrencies[pitch] ?? 0) + earned;
        }
      }
    }
  }

  if (totalShards > 0 && events) {
    events.push({
      type: 'offlineProgressApplied',
      elapsedSeconds: clampedSeconds,
      efficiency,
      earnings
    });
  }

  return {
    elapsedSeconds: safeElapsed,
    clampedSeconds,
    efficiency,
    earnings,
    totalShards
  };
}
