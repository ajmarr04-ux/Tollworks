import type { ContentDB, UpgradeDef } from './types';

/**
 * Recomputes derived stats from ContentDB + upgrade levels in strict spec order:
 * unlock baselines -> add -> mul -> set -> unlock (Spec Section 10, D-004, D-009).
 */
export class StatSheet {
  private readonly values: Map<string, number>;
  private readonly unlocks: Set<string>;

  constructor(
    content: ContentDB,
    upgradeLevels: Record<string, number>,
    timbrePerks: Record<string, number> = {}
  ) {
    const base = StatSheet.baseValues(content);
    const flags = new Set<string>();

    const active: Array<[UpgradeDef, number, boolean]> = [];
    for (const upgrade of content.upgrades) {
      const level =
        upgrade.structure === 'font'
          ? (timbrePerks[upgrade.id] ?? upgradeLevels[upgrade.id] ?? 0)
          : (upgradeLevels[upgrade.id] ?? 0);
      if (level > 0) {
        const clamped = Math.min(level, upgrade.max);
        const hasUnlock = upgrade.effects.some((e) => e.op === 'unlock' && e.value !== 0);
        active.push([upgrade, clamped, hasUnlock]);
      }
    }
    active.sort((a, b) => (a[0].id < b[0].id ? -1 : a[0].id > b[0].id ? 1 : 0));

    // Pre-collect unlock flags so D-009 level-1 unlock baselines are initialized before scaling
    for (const [upgrade] of active) {
      for (const eff of upgrade.effects) {
        if (eff.op === 'unlock' && eff.value !== 0) {
          flags.add(eff.stat);
        }
      }
    }

    // D-009: Initialize level-1 unlock baselines from constants.json
    const c = content.constants;
    if (flags.has('feature.echo_order1')) {
      base.set('wall.reflectivity', c.waves.echoBaseReflectivity);
    }
    if (flags.has('feature.sympathy')) {
      base.set('wave.sympathy_ratio', c.waves.sympathyUnlockRatio);
    }
    if (flags.has('feature.floor_tremor')) {
      base.set('shard.tremor_kappa', c.shards.floorTremorUnlockKappa);
    }

    // 1. add
    for (const [upgrade, level, hasUnlock] of active) {
      const scaleLevels = hasUnlock ? Math.max(0, level - 1) : level;
      if (scaleLevels === 0) continue;
      for (const eff of upgrade.effects) {
        if (eff.op !== 'add') continue;
        const prev = base.get(eff.stat) ?? 0;
        const next = prev + eff.value * scaleLevels;
        base.set(eff.stat, Number.isFinite(next) ? next : prev);
      }
    }

    // 2. mul
    for (const [upgrade, level, hasUnlock] of active) {
      const scaleLevels = hasUnlock ? Math.max(0, level - 1) : level;
      if (scaleLevels === 0) continue;
      for (const eff of upgrade.effects) {
        if (eff.op !== 'mul') continue;
        const prev = base.get(eff.stat) ?? 1;
        const next = prev * Math.pow(eff.value, scaleLevels);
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

    // Spec floors & caps
    const decay = base.get('wave.decay');
    if (decay !== undefined) {
      base.set('wave.decay', Math.max(decay, c.waves.minDecay));
    }
    const interval = base.get('striker.interval');
    if (interval !== undefined) {
      base.set('striker.interval', Math.max(interval, c.striker.minInterval));
    }
    const refl = base.get('wall.reflectivity');
    if (refl !== undefined) {
      base.set('wall.reflectivity', Math.min(refl, 0.86));
    }
    const symp = base.get('wave.sympathy_ratio');
    if (symp !== undefined) {
      base.set('wave.sympathy_ratio', Math.min(symp, 0.6));
    }
    const maxGen = base.get('wave.max_generation');
    if (maxGen !== undefined) {
      base.set('wave.max_generation', Math.min(maxGen, 6));
    }
    const win = base.get('interference.window');
    if (win !== undefined) {
      base.set('interference.window', Math.min(win, 0.21));
    }
    const gamma = base.get('interference.gamma');
    const timbreGamma = base.get('timbre.gamma_bonus') ?? 0;
    if (gamma !== undefined) {
      base.set('interference.gamma', Math.min(gamma, 2.0) + timbreGamma);
    }
    const crescCD = base.get('hum.crescendo_cooldown');
    if (crescCD !== undefined) {
      const hasQuickBreath = (timbrePerks['timbre.quick_breath'] ?? 0) > 0;
      const floor = hasQuickBreath ? 12.0 : c.hum.minCrescendoCooldown;
      base.set('hum.crescendo_cooldown', Math.max(crescCD, floor));
    }
    const pylonGain = base.get('pylon.gain');
    if (pylonGain !== undefined) {
      base.set('pylon.gain', Math.min(pylonGain, c.pylons.maxGain));
    }
    const pylonHops = base.get('pylon.max_hops');
    if (pylonHops !== undefined) {
      base.set('pylon.max_hops', Math.min(pylonHops, 5));
    }
    const scrapeTime = base.get('scraper.scrape_time');
    if (scrapeTime !== undefined) {
      base.set('scraper.scrape_time', Math.max(scrapeTime, c.moss.minScrapeTime));
    }
    const secBells = base.get('forge.secondary_bells');
    if (secBells !== undefined) {
      base.set('forge.secondary_bells', Math.min(secBells, c.forge.secondarySockets.length));
    }
    const offlineEff = base.get('offline.efficiency');
    if (offlineEff !== undefined) {
      base.set('offline.efficiency', Math.min(Math.max(offlineEff, 0), 1.0));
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

  static previewNextLevel(
    content: ContentDB,
    upgradeLevels: Record<string, number>,
    upgradeID: string,
    timbrePerks: Record<string, number> = {}
  ): StatSheet {
    const def = content.upgradesByID.get(upgradeID);
    if (def?.structure === 'font') {
      const nextPerks = { ...timbrePerks, [upgradeID]: (timbrePerks[upgradeID] ?? 0) + 1 };
      return new StatSheet(content, upgradeLevels, nextPerks);
    }
    const nextLevels = { ...upgradeLevels, [upgradeID]: (upgradeLevels[upgradeID] ?? 0) + 1 };
    return new StatSheet(content, nextLevels, timbrePerks);
  }

  private static baseValues(content: ContentDB): Map<string, number> {
    const c = content.constants;
    const r = content.crystals.resonanceTable;
    return new Map<string, number>([
      ['bell.great.a0', c.waves.greatBellBaseA0],
      ['bell.secondary.a0_mult', 1.0],
      ['wave.decay', c.waves.baseDecay],
      ['wave.sympathy_ratio', c.waves.sympathyBaseRatio],
      ['wave.max_generation', c.waves.maxGeneration],
      ['pile.dampening_k', c.shards.pileDampeningConstant],
      ['shard.tremor_kappa', c.shards.baseTremorKappa],
      ['mite.count', 0],
      ['mite.speed', c.mites.baseSpeed],
      ['mite.carry', c.mites.baseCarry],
      ['mite.stun_threshold', c.mites.baseStunThreshold],
      ['mite.hum_per_carrier', 0],
      ['striker.interval', c.striker.baseInterval],
      ['striker.true_strike_window', c.striker.trueStrikeWindow],
      ['striker.true_strike_multiplier', c.striker.baseTrueStrikeMultiplier],
      ['wall.reflectivity', c.waves.wallReflectivity],
      ['wall.prism_slots', 0],
      ['resonance.delta1', r[1] ?? 0.35],
      ['resonance.delta2', r[2] ?? 0.12],
      ['interference.window', c.waves.interferenceWindow],
      ['interference.gamma', c.waves.interferenceExponent],
      ['hum.max_yield_bonus', c.hum.baseMaxYieldBonus],
      ['hum.crescendo_duration', c.hum.crescendoDuration],
      ['hum.crescendo_cooldown', c.hum.crescendoCooldown],
      ['pylon.count', 0],
      ['pylon.gain', c.pylons.baseGain],
      ['pylon.max_hops', c.waves.maxPylonHops],
      ['moss.spread_interval', c.moss.baseSpreadInterval],
      ['moss.lacquer_level', 0],
      ['scraper.scrape_time', c.moss.baseScrapeTime],
      ['forge.smelt_rate', 1.0],
      ['forge.secondary_bells', 0],
      ['timbre.global_mult', 1.0],
      ['timbre.yield_mult', 1.0],
      ['timbre.gamma_bonus', 0],
      ['crystal.regrow_mult', 1.0],
      ['offline.efficiency', c.offline.baseEfficiency],
      ['recast.starting_quartz', 0]
    ]);
  }
}
