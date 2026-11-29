import constantsJSON from '../../../content/constants.json';
import chambersJSON from '../../../content/chambers.json';
import crystalsJSON from '../../../content/crystals.json';
import upgradesJSON from '../../../content/upgrades.json';
import discoveriesJSON from '../../../content/discoveries.json';
import type { StatSheet } from './statSheet';
import type {
  ChamberDef,
  ConstantsDef,
  ContentDB,
  CrystalCatalog,
  DiscoveryDef,
  UpgradeDef
} from './types';

export const DISCOVERY_CAPTIONS: Record<string, string> = {
  'discovery.first_strike.caption': 'The stone listens.',
  'discovery.mite_burrow.caption': 'Something small stirs in the burrow.',
  'discovery.striker_arm.caption': 'The bell wants a rhythm.',
  'discovery.polishing_rig.caption': 'The walls remember the sound.',
  'discovery.first_interference.caption': 'Two voices are louder than one.',
  'discovery.seal1_broken.caption': 'Above, a warmer colour.',
  'discovery.first_crescendo.caption': 'The whole cavern is singing.',
  'discovery.seal2_broken.caption': 'The sound grows thin up here.',
  'discovery.seal3_broken.caption': 'Deep green light, and a muffled hum.',
  'discovery.first_moss.caption': 'Something here drinks sound.',
  'discovery.first_smelt.caption': 'Shards remember being stone.',
  'discovery.seal4_broken.caption': 'Stone armored against a single voice.',
  'discovery.seal5_broken.caption': 'There is a lid on the world.',
  'discovery.lid_broken.caption': 'Light. And a sound no one has made.'
};

export interface StructureMeta {
  id: string;
  name: string;
  shortName: string;
  unlockDiscovery: string;
}

export const M5_STRUCTURES: readonly StructureMeta[] = [
  { id: 'great_bell', name: 'Great Bell', shortName: 'Bell', unlockDiscovery: 'discovery.first_strike' },
  { id: 'mite_burrow', name: 'Mite Burrow', shortName: 'Mites', unlockDiscovery: 'discovery.mite_burrow' },
  { id: 'striker_arm', name: 'Striker Arm', shortName: 'Striker', unlockDiscovery: 'discovery.striker_arm' },
  { id: 'polishing_rig', name: 'Polishing Rig', shortName: 'Polish', unlockDiscovery: 'discovery.polishing_rig' },
  { id: 'tuning_hall', name: 'Tuning Hall', shortName: 'Tuning', unlockDiscovery: 'discovery.seal1_broken' },
  { id: 'listening_post', name: 'Listening Post', shortName: 'Listen', unlockDiscovery: 'discovery.seal1_broken' },
  { id: 'pylon_workshop', name: 'Pylon Workshop', shortName: 'Pylons', unlockDiscovery: 'discovery.seal2_broken' },
  { id: 'scraper_den', name: 'Scraper Den', shortName: 'Scrapers', unlockDiscovery: 'discovery.first_moss' },
  { id: 'forge', name: 'The Forge', shortName: 'Forge', unlockDiscovery: 'discovery.seal3_broken' },
  { id: 'font', name: 'The Font', shortName: 'Font', unlockDiscovery: 'discovery.lid_broken' }
];

export const M4_STRUCTURES = M5_STRUCTURES.slice(0, 9);
export const M3_STRUCTURES = M5_STRUCTURES.slice(0, 7);
export const M2_STRUCTURES = M5_STRUCTURES.slice(0, 4);

export interface UpgradeDisplayMeta {
  title: string;
  lockedHint: string;
  formatStat: (stats: StatSheet) => string;
}

export const UPGRADE_DISPLAY: Record<string, UpgradeDisplayMeta> = {
  'bell.heavier_clapper': {
    title: 'Heavier Clapper',
    lockedHint: 'Amplitude',
    formatStat: (s) => `A₀ ${s.value('bell.great.a0').toFixed(1)}`
  },
  'bell.bronze_lip': {
    title: 'Bronze Lip',
    lockedHint: 'Reach',
    formatStat: (s) => `Decay ${s.value('wave.decay').toFixed(2)}/s`
  },
  'bell.bell_stand': {
    title: 'Bell Stand',
    lockedHint: 'Piles',
    formatStat: (s) => `K ${Math.round(s.value('pile.dampening_k'))}`
  },
  'bell.floor_tremor': {
    title: 'Floor Tremor',
    lockedHint: 'Push',
    formatStat: (s) =>
      s.isUnlocked('feature.floor_tremor')
        ? `Push ${s.value('shard.tremor_kappa').toFixed(1)}`
        : 'Locked'
  },
  'bell.sympathetic_stone': {
    title: 'Sympathetic Stone',
    lockedHint: 'Chains',
    formatStat: (s) =>
      s.isUnlocked('feature.sympathy')
        ? `Echo ${Math.round(s.value('wave.sympathy_ratio') * 100)}%`
        : 'Locked'
  },
  'bell.long_memory': {
    title: 'Long Memory',
    lockedHint: 'Chains',
    formatStat: (s) => `Max Gen ${Math.floor(s.value('wave.max_generation'))}`
  },
  'bell.resounding_rim': {
    title: 'Resounding Rim',
    lockedHint: 'True Strike',
    formatStat: (s) => `True ×${s.value('striker.true_strike_multiplier').toFixed(1)}`
  },
  'mite.hatch': {
    title: 'Hatch Mite',
    lockedHint: 'Workers',
    formatStat: (s) => `${Math.floor(s.value('mite.count'))} Mites`
  },
  'mite.quick_feet': {
    title: 'Quick Feet',
    lockedHint: 'Speed',
    formatStat: (s) => `${Math.round(s.value('mite.speed'))} u/s`
  },
  'mite.deep_pockets': {
    title: 'Deep Pockets',
    lockedHint: 'Carry',
    formatStat: (s) => `Carry ${Math.round(s.value('mite.carry'))}`
  },
  'mite.earmuffs': {
    title: 'Earmuffs',
    lockedHint: 'Stun',
    formatStat: (s) => `Resist ${Math.round(s.value('mite.stun_threshold'))}`
  },
  'mite.climbing_claws': {
    title: 'Climbing Claws',
    lockedHint: 'Ledges',
    formatStat: (s) => (s.isUnlocked('feature.climber_role') ? 'Climbers On' : 'Locked')
  },
  'mite.humming_mites': {
    title: 'Humming Mites',
    lockedHint: 'Hum',
    formatStat: (s) => `+${(s.value('mite.hum_per_carrier') * 1000).toFixed(0)}mH/s`
  },
  'mite.shard_toss': {
    title: 'Shard Toss',
    lockedHint: 'Chutes',
    formatStat: (s) => (s.isUnlocked('feature.shard_toss') ? '60 u toss' : 'Locked')
  },
  'striker.build': {
    title: 'Build Striker',
    lockedHint: 'Rhythm',
    formatStat: (s) =>
      s.isUnlocked('feature.striker') ? `Every ${s.value('striker.interval').toFixed(2)}s` : 'Off'
  },
  'striker.tempo': {
    title: 'Tempo',
    lockedHint: 'Tempo',
    formatStat: (s) => `${s.value('striker.interval').toFixed(2)}s`
  },
  'striker.steady_hand': {
    title: 'Steady Hand',
    lockedHint: 'Timing',
    formatStat: (s) => `±${Math.round(s.value('striker.true_strike_window') * 1000)} ms`
  },
  'striker.tireless': {
    title: 'Tireless',
    lockedHint: 'Idle',
    formatStat: (s) => (s.isUnlocked('feature.striker_tireless') ? '+30% idle' : 'Off')
  },
  'striker.off_beat': {
    title: 'Off-beat',
    lockedHint: 'Syncopate',
    formatStat: (s) => (s.isUnlocked('feature.striker_offbeat') ? '2nd strike' : 'Off')
  },
  'polish.walls': {
    title: 'Polish Walls',
    lockedHint: 'Echo',
    formatStat: (s) =>
      s.isUnlocked('feature.echo_order1')
        ? `Reflect ${Math.round(s.value('wall.reflectivity') * 100)}%`
        : 'Locked'
  },
  'polish.second_echo': {
    title: 'Second Echo',
    lockedHint: 'Echo ×2',
    formatStat: (s) => (s.isUnlocked('feature.echo_order2') ? 'Order-2 On' : 'Locked')
  },
  'polish.prism_wall': {
    title: 'Prism Wall',
    lockedHint: 'Shift',
    formatStat: (s) => `${Math.floor(s.value('wall.prism_slots'))} Prism ${Math.floor(s.value('wall.prism_slots')) === 1 ? 'Wall' : 'Walls'}`
  },
  'tuning.broad_mouth': {
    title: 'Broad Mouth',
    lockedHint: 'Resonance',
    formatStat: (s) => `R₁ ${Math.round(s.value('resonance.delta1') * 100)}%`
  },
  'tuning.wide_window': {
    title: 'Wide Window',
    lockedHint: 'Window',
    formatStat: (s) => `${Math.round(s.value('interference.window') * 1000)} ms`
  },
  'tuning.phase_lock': {
    title: 'Phase Lock',
    lockedHint: 'Exponent',
    formatStat: (s) => `γ ${s.value('interference.gamma').toFixed(1)}`
  },
  'listening.deeper_hum': {
    title: 'Deeper Hum',
    lockedHint: 'Yield',
    formatStat: (s) => `Max +${Math.round(s.value('hum.max_yield_bonus') * 100)}%`
  },
  'listening.sustain': {
    title: 'Sustain',
    lockedHint: 'Crescendo',
    formatStat: (s) => `${Math.round(s.value('hum.crescendo_duration'))}s`
  },
  'listening.short_rest': {
    title: 'Short Rest',
    lockedHint: 'Cooldown',
    formatStat: (s) => `${Math.round(s.value('hum.crescendo_cooldown'))}s rest`
  },
  'pylon.build': {
    title: 'Build Pylon',
    lockedHint: 'Relays',
    formatStat: (s) => `${Math.floor(s.value('pylon.count'))} Pylons`
  },
  'pylon.gain_coil': {
    title: 'Gain Coil',
    lockedHint: 'Relay Gain',
    formatStat: (s) => `Gain ${s.value('pylon.gain').toFixed(2)}×`
  },
  'pylon.delay_dial': {
    title: 'Delay Dial',
    lockedHint: 'Timing',
    formatStat: (s) => (s.isUnlocked('feature.pylon_delay_dial') ? '0.05–0.60s' : 'Fixed 0.30s')
  },
  'pylon.relay_depth': {
    title: 'Relay Depth',
    lockedHint: 'Hops',
    formatStat: (s) => `Max ${Math.floor(s.value('pylon.max_hops'))} hops`
  },
  'pylon.transposer': {
    title: 'Transposer',
    lockedHint: 'Pitch',
    formatStat: (s) => (s.isUnlocked('feature.pylon_transposer') ? 'Pitch Lock' : 'Passthrough')
  },
  'bell.twin_strike': {
    title: 'Twin Strike',
    lockedHint: 'Echo ×2',
    formatStat: (s) => (s.isUnlocked('feature.twin_strike') ? '+60ms Echo' : 'Locked')
  },
  'mite.lichen_diet': {
    title: 'Lichen Diet',
    lockedHint: 'Lichen',
    formatStat: (s) => `${Math.round(s.value('mite.speed'))} u/s · C${Math.round(s.value('mite.carry'))}`
  },
  'polish.moss_lacquer': {
    title: 'Moss-proof Lacquer',
    lockedHint: 'Lacquer',
    formatStat: (s) => {
      const lvl = Math.floor(s.value('moss.lacquer_level'));
      return lvl > 0 ? `${Math.pow(2, lvl)}× slower` : 'None';
    }
  },
  'listening.encore': {
    title: 'Encore',
    lockedHint: 'Extend',
    formatStat: (s) => (s.isUnlocked('feature.crescendo_encore') ? '+0.25s/True' : 'Locked')
  },
  'scraper.training': {
    title: 'Scraper Training',
    lockedHint: 'Scrapers',
    formatStat: (s) => (s.isUnlocked('feature.scraper_role') ? 'Scrapers On' : 'Locked')
  },
  'scraper.sharp_tools': {
    title: 'Sharp Tools',
    lockedHint: 'Speed',
    formatStat: (s) => `${s.value('scraper.scrape_time').toFixed(2)}s / seg`
  },
  'scraper.moss_ward': {
    title: 'Moss Ward',
    lockedHint: 'Slow Moss',
    formatStat: (s) => `Every ${Math.round(s.value('moss.spread_interval'))}s`
  },
  'scraper.verdant_scrapings': {
    title: 'Verdant Scrapings',
    lockedHint: 'Verdigris',
    formatStat: (s) => (s.isUnlocked('feature.verdant_scrapings') ? '+5% Vg' : 'Locked')
  },
  'forge.bellows': {
    title: 'Bellows',
    lockedHint: 'Smelt',
    formatStat: (s) => `${s.value('forge.smelt_rate').toFixed(2)}× smelt`
  },
  'forge.bright_bronze': {
    title: 'Bright Bronze',
    lockedHint: 'Secondary',
    formatStat: (s) => `Sec ×${s.value('bell.secondary.a0_mult').toFixed(2)}`
  },
  'forge.cast_bell': {
    title: 'Cast Secondary Bell',
    lockedHint: 'Bells',
    formatStat: (s) => `${Math.floor(s.value('forge.secondary_bells'))} / 4 Cast`
  },
  'forge.peal_loom': {
    title: 'Peal Loom',
    lockedHint: 'Sequencer',
    formatStat: (s) => (s.isUnlocked('feature.peal_loom') ? '8-Step On' : 'Locked')
  },
  'forge.accent': {
    title: 'Accent',
    lockedHint: '1.5× Cell',
    formatStat: (s) => (s.isUnlocked('feature.loom_accent') ? '1.5× Accent' : 'Locked')
  },
  'timbre.head_start_striker': {
    title: 'Clockwork Memory',
    lockedHint: 'Start w/ Striker',
    formatStat: (s) => (s.isUnlocked('feature.head_start_striker') ? 'Striker Kept' : 'Locked')
  },
  'timbre.bell_resonance': {
    title: 'Bell Resonance',
    lockedHint: '+10% A₀/lvl',
    formatStat: (s) => `A₀ ${s.value('bell.great.a0').toFixed(1)}`
  },
  'timbre.starting_mites': {
    title: 'Waking Burrow',
    lockedHint: '5 Starting Mites',
    formatStat: (s) => (s.isUnlocked('feature.head_start_mites') ? '5 Mites Start' : 'Locked')
  },
  'timbre.heirloom_bell': {
    title: 'Heirloom Bell',
    lockedHint: 'Keep 1st Sec. Bell',
    formatStat: (s) => (s.isUnlocked('feature.heirloom_bell') ? '1 Bell Kept' : 'Locked')
  },
  'timbre.sky_pitch': {
    title: 'Sky Pitch',
    lockedHint: '6th Pitch (R=0.5)',
    formatStat: (s) => (s.isUnlocked('feature.sky_pitch') ? 'Sky Unlocked' : 'Locked')
  },
  'timbre.echoing_sleep': {
    title: 'Echoing Sleep',
    lockedHint: '100% Offline',
    formatStat: (s) => `${Math.round(s.value('offline.efficiency') * 100)}% Offline`
  },
  'timbre.global_harmonic': {
    title: 'Global Harmonic',
    lockedHint: '×1.15 Strain/lvl',
    formatStat: (s) => `×${s.value('timbre.global_mult').toFixed(2)} Strain`
  },
  'timbre.shard_abundance': {
    title: 'Shard Abundance',
    lockedHint: '×1.15 Yield/lvl',
    formatStat: (s) => `×${s.value('timbre.yield_mult').toFixed(2)} Yield`
  },
  'timbre.deep_interference': {
    title: 'Deep Interference',
    lockedHint: '+0.05 γ/lvl',
    formatStat: (s) => `+${s.value('timbre.gamma_bonus').toFixed(2)} γ`
  },
  'timbre.swift_regrowth': {
    title: 'Swift Regrowth',
    lockedHint: 'Faster Sockets',
    formatStat: (s) => `×${s.value('crystal.regrow_mult').toFixed(2)} Regrow`
  },
  'timbre.endless_crescendo': {
    title: 'Endless Crescendo',
    lockedHint: '+2s Crescendo',
    formatStat: (s) => `${Math.round(s.value('hum.crescendo_duration'))}s Burst`
  },
  'timbre.quick_breath': {
    title: 'Quick Breath',
    lockedHint: '-8s Cooldown',
    formatStat: (s) => `${Math.round(s.value('hum.crescendo_cooldown'))}s CD`
  },
  'timbre.polished_memory': {
    title: 'Polished Memory',
    lockedHint: 'Start w/ Echoes',
    formatStat: (s) => (s.isUnlocked('feature.head_start_polish') ? 'Polish Kept' : 'Locked')
  },
  'timbre.pylon_blueprint': {
    title: 'Pylon Blueprint',
    lockedHint: 'Start w/ 1 Pylon',
    formatStat: (s) => (s.isUnlocked('feature.head_start_pylon') ? '1 Pylon Kept' : 'Locked')
  },
  'timbre.forge_embers': {
    title: 'Forge Embers',
    lockedHint: '×1.25 Smelt/lvl',
    formatStat: (s) => `×${s.value('forge.smelt_rate').toFixed(2)} Smelt`
  },
  'timbre.secondary_resonance': {
    title: 'Secondary Resonance',
    lockedHint: '×1.15 Sec. Bell',
    formatStat: (s) => `×${s.value('bell.secondary.a0_mult').toFixed(2)} Sec. A₀`
  },
  'timbre.mite_stride': {
    title: 'Mite Stride',
    lockedHint: '+15% Speed/Carry',
    formatStat: (s) => `${Math.round(s.value('mite.speed'))} u/s`
  },
  'timbre.moss_ward': {
    title: 'Moss Ward',
    lockedHint: 'Slower Moss',
    formatStat: (s) => `${Math.round(s.value('moss.spread_interval'))}s Spread`
  },
  'timbre.loom_memory': {
    title: 'Loom Memory',
    lockedHint: 'Keep Peal Loom',
    formatStat: (s) => (s.isUnlocked('feature.head_start_loom') ? 'Loom Kept' : 'Locked')
  },
  'timbre.first_echo': {
    title: 'First Echo',
    lockedHint: '+200 Q on Recast',
    formatStat: (s) => `+${Math.round(s.value('recast.starting_quartz'))} Q Start`
  }
};

export const TOUCHES_LABELS: Record<string, string> = {
  damage: 'Damage',
  mite_stun: 'Mite Stun',
  reach: 'Reach',
  hum: 'Hum',
  piles: 'Piles',
  shards: 'Shards',
  chutes: 'Chutes',
  chains: 'Chains',
  great_bell: 'Great Bell',
  striker: 'Striker',
  interference: 'Interference',
  active_play: 'True Strike',
  idle: 'Idle',
  ledges: 'Ledges',
  tuning: 'Tuning',
  resonance: 'Resonance',
  economy: 'Economy',
  upper_chambers: 'Upper',
  mirrors: 'Mirrors',
  damper_moss: 'Damper Moss',
  mites: 'Mites',
  echoes: 'Echoes'
};

export function loadContentDB(): ContentDB {
  const constants = constantsJSON as unknown as ConstantsDef;
  const chambers = (chambersJSON as unknown as { chambers: ChamberDef[] }).chambers;
  const crystals = crystalsJSON as unknown as CrystalCatalog;
  const upgrades = (upgradesJSON as unknown as { upgrades: UpgradeDef[] }).upgrades;
  const discoveries = (discoveriesJSON as unknown as { discoveries: DiscoveryDef[] }).discoveries;

  const upgradesByID = new Map<string, UpgradeDef>();
  for (const u of upgrades) {
    upgradesByID.set(u.id, u);
  }

  const discoveriesByID = new Map<string, DiscoveryDef>();
  for (const d of discoveries) {
    discoveriesByID.set(d.id, d);
  }

  return {
    constants,
    chambers,
    crystals,
    upgrades,
    upgradesByID,
    discoveries,
    discoveriesByID
  };
}
