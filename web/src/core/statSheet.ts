import type { ContentDB, UpgradeDef } from './types';

/**
 * Recomputes derived stats from ContentDB + upgrade levels in strict spec order:
 * add -> mul -> set -> unlock (Spec Section 10).
 */
export class StatSheet {
  private readonly values: Map<string, number>;
  private readonly unlocks: Set<string>;

  constructor(content: ContentDB, upgradeLevels: Record<string, number>) {
    const base = StatSheet.baseValues(content);
    const flags = new Set<string>();

    const active: Array<[UpgradeDef, number]> = [];
    for (const upgrade of content.upgrades) {
      const level = upgradeLevels[upgrade.id] ?? 0;
      if (level > 0) {
        active.push([upgrade, Math.min(level, upgrade.max)]);
      }
    }
    active.sort((a, b) => (a[0].id < b[0].id ? -1 : a[0].id > b[0].id ? 1 : 0));

    // 1. add
    for (const [upgrade, level] of active) {
      for (const eff of upgrade.effects) {
        if (eff.op !== 'add') continue;
        const prev = base.get(eff.stat) ?? 0;
        const next = prev + eff.value * level;
        base.set(eff.stat, Number.isFinite(next) ? next : prev);
      }
    }

    // 2. mul
    for (const [upgrade, level] of active) {
      for (const eff of upgrade.effects) {
        if (eff.op !== 'mul') continue;
        const prev = base.get(eff.stat) ?? 1;
        const next = prev * Math.pow(eff.value, level);
        base.set(eff.stat, Number.isFinite(next) ? next : prev);
      }
    }

    // 3. set
    for (const [upgrade] of active) {
      for (const eff of upgrade.effects) {
        if (eff.op !== 'set') continue;
        const prev = base.get(eff.stat) ?? 0;
        base.set(eff.stat, Number.isFinite(eff.value) ? eff.value : prev);
      }
    }

    // 4. unlock
    for (const [upgrade] of active) {
      for (const eff of upgrade.effects) {
        if (eff.op === 'unlock' && eff.value !== 0) {
          flags.add(eff.stat);
        }
      }
    }

    // Spec floors
    const decay = base.get('wave.decay');
    if (decay !== undefined) {
      base.set('wave.decay', Math.max(decay, content.constants.waves.minDecay));
    }
    const interval = base.get('striker.interval');
    if (interval !== undefined) {
      base.set('striker.interval', Math.max(interval, content.constants.striker.minInterval));
    }

    this.values = base;
    this.unlocks = flags;
  }

  value(key: string): number {
    return this.values.get(key) ?? 0;
  }

  isUnlocked(key: string): boolean {
    return this.unlocks.has(key);
  }

  private static baseValues(content: ContentDB): Map<string, number> {
    const c = content.constants;
    const r = content.crystals.resonanceTable;
    return new Map<string, number>([
      ['bell.great.a0', c.waves.greatBellBaseA0],
      ['wave.decay', c.waves.baseDecay],
      ['wave.sympathy_ratio', c.waves.sympathyBaseRatio],
      ['wave.max_generation', c.waves.maxGeneration],
      ['pile.dampening_k', c.shards.pileDampeningConstant],
      ['shard.tremor_kappa', c.shards.baseTremorKappa],
      ['mite.count', 0],
      ['mite.speed', c.mites.baseSpeed],
      ['mite.carry', c.mites.baseCarry],
      ['mite.stun_threshold', c.mites.baseStunThreshold],
      ['striker.interval', c.striker.baseInterval],
      ['striker.true_strike_window', c.striker.trueStrikeWindow],
      ['striker.true_strike_multiplier', c.striker.baseTrueStrikeMultiplier],
      ['wall.reflectivity', c.waves.wallReflectivity],
      ['resonance.delta1', r[1] ?? 0.35],
      ['resonance.delta2', r[2] ?? 0.12],
      ['interference.window', c.waves.interferenceWindow],
      ['interference.gamma', c.waves.interferenceExponent]
    ]);
  }
}
