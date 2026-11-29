import type { SplitMix64 } from './rng';
import type { StatSheet } from './statSheet';
import type {
  ConstantsDef,
  FloorBin,
  FloorHeightmap,
  GameEvent,
  GameState,
  Pitch,
  ShardParticle,
  Vec2
} from './types';
import { PITCH_ORDER } from './types';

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

export function computePileDampening(
  heightmap: FloorHeightmap,
  stats: StatSheet,
  constants: ConstantsDef
): number {
  const bellX = constants.world.bellX;
  const radius = constants.shards.pileDampeningRadius;
  const minX = bellX - radius;
  const maxX = bellX + radius;
  let pileValue = 0;
  for (let i = 0; i < heightmap.bins.length; i++) {
    const centerX = (i + 0.5) * heightmap.binWidth;
    if (centerX >= minX && centerX <= maxX) {
      pileValue += binTotalValue(heightmap.bins[i]);
    }
  }
  const k = Math.max(stats.value('pile.dampening_k'), 1e-6);
  return 1 / (1 + pileValue / k);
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

    const wholeCount = Math.max(1, Math.floor(yieldAmount));
    const perShardValue = yieldAmount / wholeCount;
    const cap = constants.shards.maxAirborneParticles;

    for (let i = 0; i < wholeCount; i++) {
      if (this.shards.length >= cap) {
        // Bundle into existing airborne shard of same pitch if possible, else last shard
        const target =
          this.shards.find((s) => s.pitch === pitch) ?? this.shards[this.shards.length - 1];
        if (target) {
          target.value += perShardValue;
          continue;
        }
      }

      // First shard drops gently down the wall toward the chute below so early strikes bank Quartz
      // and unlock Mites; remaining shards arc inward to form visible floor piles for Mites to haul.
      const inwardDir = origin.x < constants.world.width * 0.5 ? 1 : -1;
      const vx =
        i === 0
          ? inwardDir * rng.nextRange(-8, 10)
          : inwardDir * rng.nextRange(25, 115);
      const vy = i === 0 ? rng.nextRange(10, 45) : rng.nextRange(35, 120);

      this.shards.push({
        id: this.nextShardID++,
        position: { x: origin.x, y: origin.y },
        velocity: { x: vx, y: vy },
        pitch,
        value: perShardValue
      });
    }
  }

  step(state: GameState, constants: ConstantsDef, dt: number, events: GameEvent[]): void {
    const gravity = constants.shards.gravity;
    const drag = constants.shards.linearDrag;
    const restitution = constants.shards.restitution;
    const settleThreshold = constants.shards.settleSpeedThreshold;
    const worldW = constants.world.width;
    const dragFactor = Math.max(0, 1 - drag * dt);

    const remaining: ShardParticle[] = [];
    for (const s of this.shards) {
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
        events.push({ type: 'shardsBanked', pitch, amount });
      }
    }
  }
}
