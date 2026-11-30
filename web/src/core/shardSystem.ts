import type { SplitMix64 } from './rng';
import type { StatSheet } from './statSheet';
import type {
  ConstantsDef,
  ContentDB,
  FloorBin,
  FloorHeightmap,
  GameEvent,
  GameState,
  Pitch,
  ShardParticle,
  Vec2,
  Wave
} from './types';
import { PITCH_ORDER, waveAmplitude, waveRadius } from './types';

export function createEmptyHeightmap(worldWidth: number, binWidth: number): FloorHeightmap {
  const count = Math.ceil(worldWidth / binWidth);
  const bins: FloorBin[] = [];
  for (let i = 0; i < count; i++) {
    bins.push({ values: {} });
  }
  return { binWidth, bins };
}

export function binTotalValue(bin: FloorBin): number {
  let sum = 0;
  for (const pitch of PITCH_ORDER) {
    const v = bin.values[pitch];
    if (v && v > 0) sum += v;
  }
  return sum;
}

export function heightmapBinHeight(heightmap: FloorHeightmap, index: number, heightPerValue: number): number {
  const bin = heightmap.bins[index];
  if (!bin) return 0;
  return binTotalValue(bin) * heightPerValue;
}

export function computePileDampeningAt(
  heightmap: FloorHeightmap,
  centerX: number,
  stats: StatSheet,
  constants: ConstantsDef
): number {
  const radius = constants.shards.pileDampeningRadius;
  const minX = centerX - radius;
  const maxX = centerX + radius;
  let pileValue = 0;
  for (let i = 0; i < heightmap.bins.length; i++) {
    const binX = (i + 0.5) * heightmap.binWidth;
    if (binX >= minX && binX <= maxX) {
      pileValue += binTotalValue(heightmap.bins[i]);
    }
  }
  const k = Math.max(stats.value('pile.dampening_k'), 1e-6);
  return 1 / (1 + pileValue / k);
}

export function computePileDampening(
  heightmap: FloorHeightmap,
  stats: StatSheet,
  constants: ConstantsDef
): number {
  return computePileDampeningAt(heightmap, constants.world.bellX, stats, constants);
}

export interface LedgeGeometry {
  id: number;
  chamberIndex: number;
  side: 'left' | 'right';
  y: number;
  xMin: number;
  xMax: number;
  width: number;
}

export function getUnlockedLedges(state: GameState, content: ContentDB): LedgeGeometry[] {
  const worldW = content.constants.world.width;
  const result: LedgeGeometry[] = [];
  for (const chamber of content.chambers) {
    if (chamber.index > state.unlockedChambers) continue;
    for (let i = 0; i < chamber.ledges.length; i++) {
      const l = chamber.ledges[i];
      const xMin = l.side === 'left' ? 0 : worldW - l.width;
      const xMax = l.side === 'left' ? l.width : worldW;
      result.push({
        id: chamber.index * 10 + i,
        chamberIndex: chamber.index,
        side: l.side,
        y: l.y,
        xMin,
        xMax,
        width: l.width
      });
    }
  }
  return result;
}

export class ShardSystem {
  private shards: ShardParticle[] = [];
  private nextShardID = 1;

  get airborneShards(): readonly ShardParticle[] {
    return this.shards;
  }

  spawnShards(
    origin: Vec2,
    pitch: Pitch,
    yieldAmount: number,
    constants: ConstantsDef,
    rng: SplitMix64
  ): void {
    if (!Number.isFinite(yieldAmount) || yieldAmount <= 0) return;

    // Bundle large Seal bursts into at most 28 crisp airborne particles per burst
    const wholeCount = Math.min(28, Math.max(1, Math.floor(yieldAmount)));
    const perShardValue = yieldAmount / wholeCount;
    const cap = constants.shards.maxAirborneParticles;
    const isCentered = Math.abs(origin.x - constants.world.width * 0.5) < 40;

    for (let i = 0; i < wholeCount; i++) {
      if (this.shards.length >= cap) {
        const target =
          this.shards.find((s) => s.pitch === pitch) ?? this.shards[this.shards.length - 1];
        if (target) {
          target.value += perShardValue;
          continue;
        }
      }

      let vx: number;
      let vy: number;
      if (isCentered) {
        vx = rng.nextRange(-155, 155);
        vy = rng.nextRange(-40, 90);
      } else {
        // First shard drops gently down the wall toward the chute below so early strikes bank Quartz
        // and unlock Mites; remaining shards arc inward to form visible floor piles for Mites to haul.
        const inwardDir = origin.x < constants.world.width * 0.5 ? 1 : -1;
        vx =
          i === 0
            ? inwardDir * rng.nextRange(-8, 10)
            : inwardDir * rng.nextRange(25, 115);
        vy = i === 0 ? rng.nextRange(10, 45) : rng.nextRange(35, 120);
      }

      this.shards.push({
        id: this.nextShardID++,
        position: { x: origin.x, y: origin.y },
        velocity: { x: vx, y: vy },
        pitch,
        value: perShardValue
      });
    }
  }

  clear(): void {
    this.shards = [];
  }

  step(
    state: GameState,
    stats: StatSheet,
    content: ContentDB,
    activeWaves: readonly Wave[],
    dt: number,
    events: GameEvent[]
  ): void {
    const constants = content.constants;
    this.applyWaveTremor(state, stats, constants, activeWaves, dt);

    const invertedGravity = state.activeVariants?.includes('inverted_gravity') ?? false;
    const gravity = constants.shards.gravity * (invertedGravity ? -1 : 1);
    const drag = constants.shards.linearDrag;
    const restitution = constants.shards.restitution;
    const settleThreshold = constants.shards.settleSpeedThreshold;
    const worldW = constants.world.width;
    const chamberH = constants.world.chamberHeight;
    const ceilingY = Math.max(1, state.unlockedChambers) * chamberH - 16;
    const dragFactor = Math.max(0, 1 - drag * dt);
    const ledges = getUnlockedLedges(state, content);

    const remaining: ShardParticle[] = [];
    for (const s of this.shards) {
      const prevY = s.position.y;
      s.velocity.y -= gravity * dt;
      s.velocity.x *= dragFactor;
      s.velocity.y *= dragFactor;

      s.position.x += s.velocity.x * dt;
      s.position.y += s.velocity.y * dt;

      if (s.position.x < 4) {
        s.position.x = 4;
        s.velocity.x = Math.abs(s.velocity.x) * restitution;
      } else if (s.position.x > worldW - 4) {
        s.position.x = worldW - 4;
        s.velocity.x = -Math.abs(s.velocity.x) * restitution;
      }

      if (invertedGravity) {
        // Under inverted gravity, shards rise and bounce off the ceiling before settling into floor/chute bins
        if (s.position.y >= ceilingY) {
          s.position.y = ceilingY;
          const speed = Math.hypot(s.velocity.x, s.velocity.y);
          if (speed < settleThreshold) {
            const binIdx = this.binIndexForX(s.position.x, state.floorHeightmap);
            this.addValueToBin(state.floorHeightmap, binIdx, s.pitch, s.value);
            continue;
          }
          s.velocity.y = -Math.abs(s.velocity.y) * restitution;
          s.velocity.x *= 0.85;
        }
        remaining.push(s);
        continue;
      }

      // Check downward collision with any unlocked chamber ledge (Spec Section 4)
      let settledOnLedge = false;
      if (s.velocity.y <= 0 && ledges.length > 0) {
        for (const ledge of ledges) {
          if (
            s.position.x >= ledge.xMin &&
            s.position.x <= ledge.xMax &&
            prevY >= ledge.y - 1 &&
            s.position.y <= ledge.y
          ) {
            s.position.y = ledge.y;
            const speed = Math.hypot(s.velocity.x, s.velocity.y);
            if (speed < settleThreshold) {
              this.addValueToLedge(state, ledge.id, s.pitch, s.value);
              settledOnLedge = true;
            } else {
              s.velocity.y = Math.abs(s.velocity.y) * restitution;
              s.velocity.x *= 0.72;
            }
            break;
          }
        }
      }
      if (settledOnLedge) continue;

      const binIdx = this.binIndexForX(s.position.x, state.floorHeightmap);
      const floorY = Math.min(
        heightmapBinHeight(state.floorHeightmap, binIdx, constants.shards.heightPerShardValue),
        constants.shards.maxBinHeight
      );

      if (s.position.y <= floorY) {
        s.position.y = floorY;
        const speed = Math.hypot(s.velocity.x, s.velocity.y);
        if (speed < settleThreshold) {
          this.addValueToBin(state.floorHeightmap, binIdx, s.pitch, s.value);
          continue;
        }
        s.velocity.y = Math.abs(s.velocity.y) * restitution;
        s.velocity.x *= 0.85;
      }

      remaining.push(s);
    }
    this.shards = remaining;

    this.applySpillAndRepose(state.floorHeightmap, constants);
    this.bankChutes(state, constants, events);
  }

  private addValueToLedge(state: GameState, ledgeID: number, pitch: Pitch, amount: number): void {
    if (amount <= 0) return;
    let bin = state.ledgePiles[ledgeID];
    if (!bin) {
      bin = { values: {} };
      state.ledgePiles[ledgeID] = bin;
    }
    bin.values[pitch] = (bin.values[pitch] ?? 0) + amount;
  }

  /**
   * Floor Tremor (Spec Section 3): wave fronts push airborne shards radially away from wave origin
   * and sweep settled floor heightmap piles horizontally outward toward the chutes.
   */
  private applyWaveTremor(
    state: GameState,
    stats: StatSheet,
    constants: ConstantsDef,
    activeWaves: readonly Wave[],
    dt: number
  ): void {
    if (!stats.isUnlocked('feature.floor_tremor')) return;
    const kappa = stats.value('shard.tremor_kappa');
    if (kappa <= 1e-6 || activeWaves.length === 0) return;

    const bins = state.floorHeightmap.bins;
    const binW = state.floorHeightmap.binWidth;
    const transfers: Array<{ from: number; to: number; amount: number }> = [];

    for (const wave of activeWaves) {
      const prevAge = Math.max(0, (state.tick - wave.birthTick) * dt);
      const nextAge = Math.max(0, (state.tick + 1 - wave.birthTick) * dt);
      const rPrev = waveRadius(wave, prevAge);
      const rNow = waveRadius(wave, nextAge);
      const ampNow = waveAmplitude(wave, nextAge);
      if (ampNow <= 1e-6) continue;

      const rPrevSq = rPrev * rPrev;
      const rNowSq = rNow * rNow;
      const ox = wave.origin.x;
      const oy = wave.origin.y;
      const impulse = Math.min(kappa * ampNow, 450);

      // Push airborne shards radially away from wave origin
      for (let si = 0; si < this.shards.length; si++) {
        const s = this.shards[si];
        const dx = s.position.x - ox;
        if (dx > rNow || dx < -rNow) continue;
        const dy = s.position.y - oy;
        if (dy > rNow || dy < -rNow) continue;
        const distSq = dx * dx + dy * dy;
        if (distSq <= rPrevSq || distSq > rNowSq || distSq <= 1e-8) continue;
        const dist = Math.sqrt(distSq);
        s.velocity.x += (dx / dist) * impulse;
        s.velocity.y += (dy / dist) * impulse;
      }

      // Sweep settled floor bins horizontally away from wave origin
      const sweepFrac = Math.min(0.65, (kappa * ampNow) / 140);
      if (sweepFrac <= 1e-6) continue;

      // Skip floor scan if wave front hasn't reached y=0 or has passed the farthest floor bin
      if (rNow < oy) continue;
      const maxFloorX = Math.max(ox, constants.world.width - ox);
      if (rPrevSq > maxFloorX * maxFloorX + oy * oy) continue;

      const dySq = oy * oy;
      for (let i = 0; i < bins.length; i++) {
        const cx = (i + 0.5) * binW;
        if (cx < constants.world.leftChuteX || cx > constants.world.rightChuteX) continue;
        const dx = cx - ox;
        if (dx > rNow || dx < -rNow) continue;
        const distSq = dx * dx + dySq;
        if (distSq <= rPrevSq || distSq > rNowSq) continue;
        const total = binTotalValue(bins[i]);
        if (total <= 1e-6) continue;

        if (Math.abs(dx) < 1e-3) {
          if (i > 0) transfers.push({ from: i, to: i - 1, amount: total * sweepFrac * 0.5 });
          if (i + 1 < bins.length) {
            transfers.push({ from: i, to: i + 1, amount: total * sweepFrac * 0.5 });
          }
        } else {
          const targetIdx = dx > 0 ? i + 1 : i - 1;
          if (targetIdx >= 0 && targetIdx < bins.length) {
            transfers.push({ from: i, to: targetIdx, amount: total * sweepFrac });
          }
        }
      }
    }

    for (const tr of transfers) {
      this.transferProportional(bins[tr.from], bins[tr.to], tr.amount);
    }
  }

  private binIndexForX(x: number, heightmap: FloorHeightmap): number {
    const idx = Math.floor(x / heightmap.binWidth);
    return Math.min(Math.max(idx, 0), heightmap.bins.length - 1);
  }

  private addValueToBin(heightmap: FloorHeightmap, idx: number, pitch: Pitch, amount: number): void {
    const bin = heightmap.bins[idx];
    if (!bin || amount <= 0) return;
    bin.values[pitch] = (bin.values[pitch] ?? 0) + amount;
  }

  private applySpillAndRepose(heightmap: FloorHeightmap, constants: ConstantsDef): void {
    const bins = heightmap.bins;
    const hPerVal = constants.shards.heightPerShardValue;
    const maxVal = constants.shards.maxBinHeight / hPerVal;
    const maxDeltaVal = constants.shards.reposeMaxDelta / hPerVal;

    // Overflow spill above maxBinHeight
    for (let i = 0; i < bins.length; i++) {
      const total = binTotalValue(bins[i]);
      if (total <= maxVal) continue;
      const excess = total - maxVal;
      const leftValid = i > 0;
      const rightValid = i + 1 < bins.length;
      if (leftValid && rightValid) {
        this.transferProportional(bins[i], bins[i - 1], excess * 0.5);
        this.transferProportional(bins[i], bins[i + 1], excess * 0.5);
      } else if (leftValid) {
        this.transferProportional(bins[i], bins[i - 1], excess);
      } else if (rightValid) {
        this.transferProportional(bins[i], bins[i + 1], excess);
      }
    }

    // Angle of repose pass
    for (let i = 0; i < bins.length - 1; i++) {
      const leftVal = binTotalValue(bins[i]);
      const rightVal = binTotalValue(bins[i + 1]);
      const diff = leftVal - rightVal;
      if (diff > maxDeltaVal) {
        this.transferProportional(bins[i], bins[i + 1], (diff - maxDeltaVal) * 0.5);
      } else if (-diff > maxDeltaVal) {
        this.transferProportional(bins[i + 1], bins[i], (-diff - maxDeltaVal) * 0.5);
      }
    }
  }

  private transferProportional(from: FloorBin, to: FloorBin, amount: number): void {
    const total = binTotalValue(from);
    if (total <= 1e-9 || amount <= 1e-9) return;
    const ratio = Math.min(amount / total, 1);
    for (const pitch of PITCH_ORDER) {
      const v = from.values[pitch] ?? 0;
      if (v <= 0) continue;
      const moved = v * ratio;
      from.values[pitch] = Math.max(0, v - moved);
      to.values[pitch] = (to.values[pitch] ?? 0) + moved;
    }
  }

  private bankChutes(state: GameState, constants: ConstantsDef, events: GameEvent[]): void {
    const bins = state.floorHeightmap.bins;
    const binW = state.floorHeightmap.binWidth;
    const bankedTotals: Partial<Record<Pitch, number>> = {};

    for (let i = 0; i < bins.length; i++) {
      const centerX = (i + 0.5) * binW;
      if (centerX >= constants.world.leftChuteX && centerX <= constants.world.rightChuteX) {
        continue;
      }
      const bin = bins[i];
      for (const pitch of PITCH_ORDER) {
        const v = bin.values[pitch] ?? 0;
        if (v > 0) {
          bankedTotals[pitch] = (bankedTotals[pitch] ?? 0) + v;
          bin.values[pitch] = 0;
        }
      }
    }

    for (const pitch of PITCH_ORDER) {
      const amount = bankedTotals[pitch] ?? 0;
      if (amount > 0) {
        state.currencies[pitch] = (state.currencies[pitch] ?? 0) + amount;
        state.lifetimeCurrencies[pitch] = (state.lifetimeCurrencies[pitch] ?? 0) + amount;
        state.runLifetimeCurrencies[pitch] = (state.runLifetimeCurrencies[pitch] ?? 0) + amount;
        events.push({ type: 'shardsBanked', pitch, amount });
      }
    }
  }
}
