import { binTotalValue } from './shardSystem';
import type { StatSheet } from './statSheet';
import type {
  ConstantsDef,
  GameEvent,
  GameState,
  MiteState,
  Pitch,
  Wave
} from './types';
import { PITCH_ORDER, waveAmplitude, waveRadius } from './types';

export function syncMiteCount(state: GameState, stats: StatSheet, constants: ConstantsDef): void {
  const target = Math.max(0, Math.floor(stats.value('mite.count')));
  while (state.mites.length < target) {
    const id = state.mites.length + 1;
    const offset = ((id % 5) - 2) * 8;
    state.mites.push({
      id,
      x: constants.world.bellX + offset,
      role: 'carrier',
      state: 'seeking',
      carriedPitch: null,
      carriedAmount: 0,
      stunRemaining: 0,
      walkPhase: 0
    });
  }
  if (state.mites.length > target) {
    state.mites.length = target;
  }
}

export class MiteSystem {
  private stunnedWavePairs = new Set<string>();

  step(
    state: GameState,
    stats: StatSheet,
    constants: ConstantsDef,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    if (state.mites.length === 0) return;

    this.checkWaveStuns(state, stats, constants, activeWaves, dt, events);

    const speed = stats.value('mite.speed');
    const carryCap = Math.max(stats.value('mite.carry'), 1);
    const leftChuteTarget = constants.world.leftChuteX - 4;
    const rightChuteTarget = constants.world.rightChuteX + 4;

    for (const mite of state.mites) {
      if (mite.state === 'stunned') {
        mite.stunRemaining -= dt;
        if (mite.stunRemaining <= 1e-9) {
          mite.stunRemaining = 0;
          mite.state = mite.carriedAmount > 0 ? 'returning' : 'seeking';
        }
        continue;
      }

      if (mite.state === 'returning') {
        const distLeft = Math.abs(mite.x - leftChuteTarget);
        const distRight = Math.abs(mite.x - rightChuteTarget);
        const targetX = distLeft <= distRight ? leftChuteTarget : rightChuteTarget;
        if (this.moveToward(mite, targetX, speed * dt)) {
          if (mite.carriedPitch && mite.carriedAmount > 0) {
            const p = mite.carriedPitch;
            const amt = mite.carriedAmount;
            state.currencies[p] = (state.currencies[p] ?? 0) + amt;
            state.lifetimeCurrencies[p] = (state.lifetimeCurrencies[p] ?? 0) + amt;
            events.push({ type: 'shardsBanked', pitch: p, amount: amt });
          }
          mite.carriedPitch = null;
          mite.carriedAmount = 0;
          mite.state = 'seeking';
        }
      } else {
        const targetBinIdx = this.findBestPileBin(mite.x, state, constants);
        if (targetBinIdx === -1) continue;
        const targetX = (targetBinIdx + 0.5) * state.floorHeightmap.binWidth;
        if (this.moveToward(mite, targetX, speed * dt)) {
          const scooped = this.scoopFromBin(state, targetBinIdx, carryCap);
          if (scooped) {
            mite.carriedPitch = scooped.pitch;
            mite.carriedAmount = scooped.amount;
            mite.state = 'returning';
          }
        }
      }
    }
  }

  private checkWaveStuns(
    state: GameState,
    stats: StatSheet,
    constants: ConstantsDef,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    const threshold = stats.value('mite.stun_threshold');
    const stunDuration = constants.mites.stunDuration;
    let newlyStunned = 0;

    const aliveWaveIDs = new Set<number>();
    for (const w of activeWaves) {
      aliveWaveIDs.add(w.id);
      const prevAge = Math.max(0, (state.tick - w.birthTick) * dt);
      const nextAge = Math.max(0, (state.tick + 1 - w.birthTick) * dt);
      const rPrev = waveRadius(w, prevAge);
      const rNow = waveRadius(w, nextAge);
      const ampNow = waveAmplitude(w, nextAge);
      if (ampNow <= threshold) continue;

      for (const mite of state.mites) {
        const dist = Math.hypot(mite.x - w.origin.x, -w.origin.y);
        if (!(rPrev < dist && dist <= rNow)) continue;
        const pairKey = `${w.id}:${mite.id}`;
        if (this.stunnedWavePairs.has(pairKey)) continue;
        this.stunnedWavePairs.add(pairKey);
        mite.state = 'stunned';
        mite.stunRemaining = stunDuration;
        newlyStunned += 1;
      }
    }

    if (newlyStunned > 0) {
      events.push({ type: 'mitesStunned', count: newlyStunned });
    }

    for (const key of this.stunnedWavePairs) {
      const waveID = Number(key.slice(0, key.indexOf(':')));
      if (!aliveWaveIDs.has(waveID)) {
        this.stunnedWavePairs.delete(key);
      }
    }
  }

  private moveToward(mite: MiteState, targetX: number, maxStep: number): boolean {
    const dx = targetX - mite.x;
    if (Math.abs(dx) <= maxStep) {
      mite.x = targetX;
      mite.walkPhase = (mite.walkPhase + 0.15) % 1;
      return true;
    }
    mite.x += Math.sign(dx) * maxStep;
    mite.walkPhase = (mite.walkPhase + 0.15) % 1;
    return false;
  }

  private findBestPileBin(miteX: number, state: GameState, constants: ConstantsDef): number {
    const bins = state.floorHeightmap.bins;
    const binW = state.floorHeightmap.binWidth;
    let bestIdx = -1;
    let bestVal = 0;
    let bestDist = Infinity;

    for (let i = 0; i < bins.length; i++) {
      const cx = (i + 0.5) * binW;
      if (cx < constants.world.leftChuteX || cx > constants.world.rightChuteX) continue;
      const val = binTotalValue(bins[i]);
      if (val <= 1e-6) continue;
      const dist = Math.abs(cx - miteX);
      if (val > bestVal + 1e-6 || (Math.abs(val - bestVal) <= 1e-6 && dist < bestDist)) {
        bestVal = val;
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private scoopFromBin(
    state: GameState,
    binIdx: number,
    carryCap: number
  ): { pitch: Pitch; amount: number } | null {
    const bin = state.floorHeightmap.bins[binIdx];
    if (!bin) return null;
    let bestPitch: Pitch | null = null;
    let bestVal = 0;
    for (const p of PITCH_ORDER) {
      const v = bin.values[p] ?? 0;
      if (v > bestVal) {
        bestVal = v;
        bestPitch = p;
      }
    }
    if (!bestPitch || bestVal <= 1e-9) return null;
    const taken = Math.min(bestVal, carryCap);
    bin.values[bestPitch] = Math.max(0, bestVal - taken);
    return { pitch: bestPitch, amount: taken };
  }
}
