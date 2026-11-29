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
  'discovery.first_moss.caption': 'Something here drinks sound.',
  'discovery.first_smelt.caption': 'Shards remember being stone.',
  'discovery.seal5_broken.caption': 'There is a lid on the world.',
  'discovery.lid_broken.caption': 'Light. And a sound no one has made.'
};

export interface StructureMeta {
  id: string;
  name: string;
  shortName: string;
  unlockDiscovery: string;
}

export const M2_STRUCTURES: readonly StructureMeta[] = [
  { id: 'great_bell', name: 'Great Bell', shortName: 'Bell', unlockDiscovery: 'discovery.first_strike' },
  { id: 'mite_burrow', name: 'Mite Burrow', shortName: 'Mites', unlockDiscovery: 'discovery.mite_burrow' },
  { id: 'striker_arm', name: 'Striker Arm', shortName: 'Striker', unlockDiscovery: 'discovery.striker_arm' },
  { id: 'polishing_rig', name: 'Polishing Rig', shortName: 'Polish', unlockDiscovery: 'discovery.polishing_rig' }
];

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
  'polish.walls': {
    title: 'Polish Walls',
    lockedHint: 'Echo',
    formatStat: (s) =>
      s.isUnlocked('feature.echo_order1')
        ? `Reflect ${Math.round(s.value('wall.reflectivity') * 100)}%`
        : 'Locked'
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
  interference: 'Interference',
  active_play: 'True Strike',
  idle: 'Idle'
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
