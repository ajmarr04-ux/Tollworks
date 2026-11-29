import { seedChamber1Crystals } from './crystalSystem';
import { createDefaultForgeState } from './forgeSystem';
import { createEmptyHeightmap } from './shardSystem';
import type { StatSheet } from './statSheet';
import type {
  BasePitch,
  ContentDB,
  GameEvent,
  GameState,
  RecastVariant
} from './types';
import { CURRENCY_ORDER, PITCH_ORDER, RECAST_VARIANTS } from './types';

export function createZeroBasePitchRecord(): Record<BasePitch, number> {
  return {
    quartz: 0,
    amber: 0,
    cobalt: 0,
    verdigris: 0,
    violet: 0
  };
}

/**
 * Computes Q-equivalent for the current run using Spec Section 7 weights:
 * Q = 1, Am = 10, Co = 100, Vg = 1e3, Vi = 1e4.
 */
export function computeRunQEquivalent(state: GameState, content: ContentDB): number {
  const weights = content.constants.recast.colorWeights;
  let total = 0;
  for (const pitch of PITCH_ORDER) {
    const earned = state.runLifetimeCurrencies?.[pitch] ?? state.lifetimeCurrencies[pitch] ?? 0;
    total += Math.max(0, earned) * (weights[pitch] ?? 1);
  }
  return total;
}

/**
 * Timbre earned on Recast = floor(sqrt(runQEquivalent / 1e6)) (Spec Section 7).
 */
export function computePendingTimbre(state: GameState, content: ContentDB): number {
  const qEquiv = computeRunQEquivalent(state, content);
  const divisor = Math.max(content.constants.recast.timbreDivisor, 1);
  if (qEquiv <= 0) return 0;
  return Math.floor(Math.sqrt(qEquiv / divisor));
}

export function nextVariantForRecast(
  nextRecastCount: number,
  activeVariants: readonly RecastVariant[]
): RecastVariant {
  for (const v of RECAST_VARIANTS) {
    if (!activeVariants.includes(v)) return v;
  }
  const idx = (Math.max(1, nextRecastCount) - 1) % RECAST_VARIANTS.length;
  return RECAST_VARIANTS[idx];
}

export interface RecastOutcome {
  recastCount: number;
  timbreEarned: number;
  variant: RecastVariant;
}

/**
 * Executes a full Font Recast (Spec Section 7):
 * - Awards pending Timbre
 * - Increments recastCount (multiplying future Seal & Lid HP by 8^recastCount)
 * - Activates a variant rule (inverted_gravity / wandering_moss / mirrored_walls)
 * - Resets cavern, non-Timbre currencies, and run upgrades
 * - Preserves Timbre perks, Loom patterns, Pylon layouts, and lifetime statistics
 * - Applies head-start Timbre perks (Striker, 5 Mites, Heirloom Bell, Polish, Pylon, Loom, Starting Quartz)
 */
export function performRecast(
  state: GameState,
  content: ContentDB,
  stats: StatSheet,
  events: GameEvent[],
  requestedVariant?: RecastVariant
): RecastOutcome | null {
  if (!state.lidBroken && state.recastCount === 0) {
    return null;
  }

  const timbreEarned = computePendingTimbre(state, content);
  state.currencies.timbre = (state.currencies.timbre ?? 0) + timbreEarned;
  state.lifetimeCurrencies.timbre = (state.lifetimeCurrencies.timbre ?? 0) + timbreEarned;

  state.recastCount += 1;
  const variant =
    requestedVariant && RECAST_VARIANTS.includes(requestedVariant)
      ? requestedVariant
      : nextVariantForRecast(state.recastCount, state.activeVariants);

  if (!state.activeVariants.includes(variant)) {
    state.activeVariants.push(variant);
  }

  // Snapshot current Pylon layout so it restores as Pylons are unlocked in the new run
  if (state.pylons.length > 0) {
    state.savedPylonLayout = state.pylons.map((p) => ({
      position: { x: p.position.x, y: p.position.y },
      delay: p.delay,
      outputPitch: p.outputPitch
    }));
  }

  // Reset non-Timbre currencies and run-lifetime tracking
  for (const c of CURRENCY_ORDER) {
    if (c !== 'timbre') {
      state.currencies[c] = 0;
    }
    state.runLifetimeCurrencies[c] = 0;
  }

  // Reset cavern & run state while keeping timbrePerks, loom patterns, savedPylonLayout, and stats
  state.upgradeLevels = {};
  state.unlockedDiscoveries = ['discovery.lid_broken'];
  state.greatBellPitch = 'quartz';
  state.retuneDullRemaining = 0;
  state.humLevel = 0;
  state.crescendoHoldTimer = 0;
  state.crescendoRemaining = 0;
  state.crescendoCooldownRemaining = 0;
  state.prismWalls = { left: false, right: false };
  state.unlockedChambers = 1;
  state.sealStages = {};
  state.lidBroken = false;
  state.crystals = seedChamber1Crystals(content, state.recastCount);
  state.floorHeightmap = createEmptyHeightmap(
    content.constants.world.width,
    content.constants.shards.heightmapBinWidth
  );
  state.ledgePiles = {};
  state.mites = [];
  state.miteRoleTargets = { climber: 0, scraper: 0 };
  state.striker = {
    beatTimer: 0,
    beatConsumed: false,
    timeSinceLastBeat: 0,
    timeSinceLastTouch: 0,
    offbeatOffset: 0.5,
    offbeatFiredThisCycle: false
  };
  state.pylons = [];
  state.mossSegments = [];
  state.mossSeeded = false;
  state.mossSpreadTimer = 0;
  state.forge = createDefaultForgeState();
  state.secondaryBells = [];
  state.pendingBellEchoes = [];
  state.loom.currentStep = 0;
  state.loom.stepTimer = 0;
  state.idleRatesByPitch = createZeroBasePitchRecord();
  state.stats.runElapsedSec = 0;

  // Apply head-start Timbre perks
  const addDiscovery = (id: string) => {
    if (!state.unlockedDiscoveries.includes(id)) {
      state.unlockedDiscoveries.push(id);
    }
  };

  if (stats.isUnlocked('feature.head_start_striker')) {
    state.upgradeLevels['striker.build'] = 1;
    addDiscovery('discovery.first_strike');
    addDiscovery('discovery.striker_arm');
  }
  if (stats.isUnlocked('feature.head_start_mites')) {
    state.upgradeLevels['mite.hatch'] = 5;
    addDiscovery('discovery.first_strike');
    addDiscovery('discovery.mite_burrow');
  }
  if (stats.isUnlocked('feature.heirloom_bell')) {
    state.upgradeLevels['forge.cast_bell'] = 1;
    addDiscovery('discovery.seal3_broken');
    addDiscovery('discovery.first_smelt');
  }
  if (stats.isUnlocked('feature.head_start_polish')) {
    state.upgradeLevels['polish.walls'] = 1;
    addDiscovery('discovery.polishing_rig');
  }
  if (stats.isUnlocked('feature.head_start_pylon')) {
    state.upgradeLevels['pylon.build'] = 1;
    addDiscovery('discovery.seal2_broken');
  }
  if (stats.isUnlocked('feature.head_start_loom')) {
    state.upgradeLevels['forge.peal_loom'] = 1;
    state.loom.enabled = true;
    addDiscovery('discovery.seal3_broken');
    addDiscovery('discovery.seal4_broken');
  }

  const startQ = stats.value('recast.starting_quartz');
  if (startQ > 0) {
    state.currencies.quartz = startQ;
    state.runLifetimeCurrencies.quartz = startQ;
    addDiscovery('discovery.first_strike');
    addDiscovery('discovery.mite_burrow');
  }

  events.push({
    type: 'recastCompleted',
    recastCount: state.recastCount,
    timbreEarned,
    variant
  });

  return { recastCount: state.recastCount, timbreEarned, variant };
}
