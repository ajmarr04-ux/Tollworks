import type { StatSheet } from './statSheet';
import { unlockDiscovery } from './strikerSystem';
import type {
  BasePitch,
  ContentDB,
  GameEvent,
  GameState,
  ListeningStatsSnapshot,
  Pitch,
  Wave
} from './types';
import { PITCH_ORDER, waveAmplitude } from './types';

interface RollingEntry {
  tick: number;
  pitch?: Pitch;
  amount?: number;
  k?: number;
  crystalID?: number;
  chamberIndex?: number;
  damage?: number;
}

/**
 * Listening Post — Hum & Crescendo engine (Spec Section 5.6) plus 60-second diagnostic stats.
 */
export class HumSystem {
  private lastWaveEnergy = 0;
  private lastEnergyThreshold = 30;
  private shardLog: RollingEntry[] = [];
  private hitLog: RollingEntry[] = [];

  get waveEnergy(): number {
    return this.lastWaveEnergy;
  }

  get energyThreshold(): number {
    return this.lastEnergyThreshold;
  }

  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    const humCfg = content.constants.hum;

    // 1. Sum A(t) across all active direct waves (images excluded)
    let energy = 0;
    for (const w of activeWaves) {
      const age = Math.max(0, (state.tick + 1 - w.birthTick) * dt);
      energy += waveAmplitude(w, age);
    }
    const bellA0 = Math.max(stats.value('bell.great.a0'), 1e-6);
    const threshold = humCfg.thresholdBellMultiplier * bellA0;
    this.lastWaveEnergy = energy;
    this.lastEnergyThreshold = threshold;

    // 2. Update Hum level H ∈ [0, 1]
    const prevHum = state.humLevel;
    let deltaH = 0;
    if (energy >= threshold) {
      const ratio = Math.min(Math.max((energy - threshold) / threshold, 0), 1);
      deltaH += humCfg.riseRate * ratio * dt;
    } else {
      deltaH -= humCfg.fallRate * dt;
    }

    // Humming Mites: each carrying, non-stunned Mite adds hum_per_carrier/s
    const miteHumRate = stats.value('mite.hum_per_carrier');
    if (miteHumRate > 0) {
      let carryingCount = 0;
      for (const m of state.mites) {
        if (m.state !== 'stunned' && m.carriedAmount > 0) {
          carryingCount += 1;
        }
      }
      deltaH += carryingCount * miteHumRate * dt;
    }

    state.humLevel = Math.min(1, Math.max(0, state.humLevel + deltaH));
    if (Math.abs(state.humLevel - prevHum) >= 0.005) {
      events.push({ type: 'humChanged', level: state.humLevel });
    }

    // 3. Crescendo state machine
    if (state.crescendoRemaining > 0) {
      state.crescendoRemaining = Math.max(0, state.crescendoRemaining - dt);
      if (state.crescendoRemaining <= 1e-9) {
        state.crescendoRemaining = 0;
        state.crescendoCooldownRemaining = Math.max(
          stats.value('hum.crescendo_cooldown'),
          humCfg.minCrescendoCooldown
        );
        events.push({ type: 'crescendoEnded' });
      }
    } else if (state.crescendoCooldownRemaining > 0) {
      state.crescendoCooldownRemaining = Math.max(0, state.crescendoCooldownRemaining - dt);
      state.crescendoHoldTimer = 0;
    } else if (state.unlockedChambers >= 2) {
      // Listening Post unlocks upon entering Chamber 2
      if (state.humLevel >= 0.999) {
        state.crescendoHoldTimer += dt;
        if (state.crescendoHoldTimer >= humCfg.crescendoHoldTime - 1e-9) {
          state.crescendoHoldTimer = 0;
          state.crescendoRemaining = Math.max(
            stats.value('hum.crescendo_duration'),
            humCfg.crescendoDuration
          );
          unlockDiscovery('discovery.first_crescendo', state, events);
          events.push({ type: 'crescendoStarted' });
        }
      } else {
        state.crescendoHoldTimer = 0;
      }
    }
  }

  recordEvents(state: GameState, events: readonly GameEvent[]): void {
    const tick = state.tick;
    const cutoff = tick - 60 * 60; // 60 seconds at 60 Hz

    for (const ev of events) {
      if (ev.type === 'shardsBanked') {
        this.shardLog.push({ tick, pitch: ev.pitch, amount: ev.amount });
      } else if (ev.type === 'crystalHit') {
        const crystal = state.crystals.find((c) => c.socketID === ev.crystalID);
        this.hitLog.push({
          tick,
          k: ev.k,
          crystalID: ev.crystalID,
          pitch: crystal?.pitch ?? 'quartz',
          chamberIndex: crystal?.chamberIndex ?? 1,
          damage: ev.strain
        });
      }
    }

    if (this.shardLog.length > 0 && this.shardLog[0].tick < cutoff) {
      let i = 0;
      while (i < this.shardLog.length && this.shardLog[i].tick < cutoff) i++;
      this.shardLog.splice(0, i);
    }
    if (this.hitLog.length > 0 && this.hitLog[0].tick < cutoff) {
      let i = 0;
      while (i < this.hitLog.length && this.hitLog[i].tick < cutoff) i++;
      this.hitLog.splice(0, i);
    }
  }

  getStatsSnapshot(currentTick: number): ListeningStatsSnapshot {
    const windowSec = Math.min(Math.max(currentTick / 60, 1), 60);
    const shardsPerSecByPitch: Record<BasePitch, number> = {
      quartz: 0,
      amber: 0,
      cobalt: 0,
      verdigris: 0,
      violet: 0
    };
    for (const entry of this.shardLog) {
      if (entry.pitch && entry.pitch !== 'sky' && entry.amount) {
        shardsPerSecByPitch[entry.pitch] += entry.amount / windowSec;
      }
    }

    const kHistogram = { k1: 0, k2: 0, k3: 0, k4Plus: 0 };
    const damageByCrystal = new Map<
      number,
      { crystalID: number; pitch: Pitch; chamberIndex: number; damage: number }
    >();

    for (const entry of this.hitLog) {
      const k = entry.k ?? 1;
      if (k <= 1) kHistogram.k1 += 1;
      else if (k === 2) kHistogram.k2 += 1;
      else if (k === 3) kHistogram.k3 += 1;
      else kHistogram.k4Plus += 1;

      if (entry.crystalID !== undefined && entry.damage) {
        const prev = damageByCrystal.get(entry.crystalID);
        if (prev) {
          prev.damage += entry.damage;
        } else {
          damageByCrystal.set(entry.crystalID, {
            crystalID: entry.crystalID,
            pitch: entry.pitch ?? 'quartz',
            chamberIndex: entry.chamberIndex ?? 1,
            damage: entry.damage
          });
        }
      }
    }

    const topCrystals = [...damageByCrystal.values()]
      .sort((a, b) => b.damage - a.damage)
      .slice(0, 3);

    // Ensure finite values
    for (const p of PITCH_ORDER) {
      if (!Number.isFinite(shardsPerSecByPitch[p])) shardsPerSecByPitch[p] = 0;
    }

    return {
      shardsPerSecByPitch,
      kHistogram,
      topCrystals,
      waveEnergy: this.lastWaveEnergy,
      energyThreshold: this.lastEnergyThreshold
    };
  }
}

export function shardYieldMultiplier(state: GameState, stats: StatSheet): number {
  const hMax = stats.value('hum.max_yield_bonus');
  const humMult = 1 + Math.min(Math.max(state.humLevel, 0), 1) * Math.max(hMax, 0);
  const timbreYieldMult = Math.max(stats.value('timbre.yield_mult'), 1.0);
  return humMult * timbreYieldMult;
}
