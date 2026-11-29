export type BasePitch = 'quartz' | 'amber' | 'cobalt' | 'verdigris' | 'violet';
export type Pitch = BasePitch | 'sky';
export type Currency =
  | 'quartz'
  | 'amber'
  | 'cobalt'
  | 'verdigris'
  | 'violet'
  | 'lichen'
  | 'alloy'
  | 'timbre';

export type CrystalKind = 'plain' | 'mirror' | 'hollow' | 'armored' | 'seal' | 'lid';
export type SourceKind = 'bell' | 'secondaryBell' | 'crystal' | 'pylon' | 'hollow' | 'mirror';
export type BuyCount = 'one' | 'ten' | 'max';
export type RecastVariant = 'inverted_gravity' | 'wandering_moss' | 'mirrored_walls';

export const PITCH_ORDER: readonly BasePitch[] = ['quartz', 'amber', 'cobalt', 'verdigris', 'violet'];
export const ALL_PITCHES: readonly Pitch[] = ['quartz', 'amber', 'cobalt', 'verdigris', 'violet', 'sky'];
export const RECAST_VARIANTS: readonly RecastVariant[] = [
  'inverted_gravity',
  'wandering_moss',
  'mirrored_walls'
];
export const CURRENCY_ORDER: readonly Currency[] = [
  'quartz',
  'amber',
  'cobalt',
  'verdigris',
  'violet',
  'lichen',
  'alloy',
  'timbre'
];

export function pitchIndex(pitch: Pitch): number {
  return ALL_PITCHES.indexOf(pitch);
}

export function isBasePitch(pitch: Pitch): pitch is BasePitch {
  return pitch !== 'sky';
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ConstantsDef {
  world: {
    width: number;
    chamberHeight: number;
    bellX: number;
    leftChuteX: number;
    rightChuteX: number;
    apertureWidth: number;
  };
  waves: {
    greatBellBaseA0: number;
    baseDecay: number;
    minDecay: number;
    baseSpeed: number;
    pitchSpeedBonusPerIndex: number;
    expireMinAmplitude: number;
    expireMaxRadius: number;
    maxActiveSimWaves: number;
    maxDrawnWaves: number;
    maxAmplitudeMultiplierOfBell: number;
    apertureTransmission: number;
    interferenceWindow: number;
    interferenceExponent: number;
    sympathyBaseRatio: number;
    sympathyUnlockRatio: number;
    maxGeneration: number;
    maxPylonHops: number;
    pylonRefractoryPeriod: number;
    wallReflectivity: number;
    echoBaseReflectivity: number;
  };
  shards: {
    gravity: number;
    restitution: number;
    linearDrag: number;
    maxAirborneParticles: number;
    settleSpeedThreshold: number;
    heightmapBinWidth: number;
    heightPerShardValue: number;
    maxBinHeight: number;
    reposeMaxDelta: number;
    pileDampeningRadius: number;
    pileDampeningConstant: number;
    baseTremorKappa: number;
    floorTremorUnlockKappa: number;
  };
  mites: {
    baseSpeed: number;
    baseCarry: number;
    baseStunThreshold: number;
    stunDuration: number;
    shardTossRange: number;
  };
  crystals: {
    socketRegrowTime: number;
    minSocketRegrowTime: number;
  };
  striker: {
    baseInterval: number;
    minInterval: number;
    trueStrikeWindow: number;
    trueStrikeHumBonus: number;
    baseTrueStrikeMultiplier: number;
    tirelessIdleSeconds: number;
    tirelessTempoMultiplier: number;
    twinStrikeDelay: number;
  };
  tuning: {
    retuneDullDuration: number;
    retuneDullMultiplier: number;
  };
  hum: {
    thresholdBellMultiplier: number;
    riseRate: number;
    fallRate: number;
    baseMaxYieldBonus: number;
    crescendoHoldTime: number;
    crescendoDuration: number;
    crescendoCooldown: number;
    minCrescendoCooldown: number;
    crescendoAmplitudeMultiplier: number;
    crescendoDecayMultiplier: number;
    crescendoGammaBonus: number;
    encoreExtensionSeconds: number;
  };
  pylons: {
    baseDelay: number;
    minDelay: number;
    maxDelay: number;
    baseGain: number;
    maxGain: number;
    radius: number;
    apertureBandHalfHeight: number;
  };
  moss: {
    segmentHeight: number;
    baseSpreadInterval: number;
    initialSpreadDelay: number;
    baseScrapeTime: number;
    minScrapeTime: number;
    lichenPerSegment: number;
    verdantYieldRatio: number;
    lacquerSlowMultiplier: number;
    seedSegments: Array<{ side: 'left' | 'right'; index: number }>;
  };
  forge: {
    smeltInputPerColor: number;
    baseSmeltDuration: number;
    secondaryBellBaseRatio: number;
    secondarySockets: Array<{
      id: number;
      x: number;
      y: number;
      label: string;
      defaultPitch: BasePitch;
      ledgeID?: number;
    }>;
  };
  loom: {
    steps: number;
    stepsPerBeat: number;
    accentAmplitudeMultiplier: number;
    accentHumCost: number;
  };
  offline: {
    capSeconds: number;
    baseEfficiency: number;
    idleThresholdSeconds: number;
    rollingWindowSeconds: number;
    fallbackRateMultiplier: number;
  };
  lid: {
    regrowRatePerSecond: number;
    recastHpMultiplier: number;
    bandSpacing: number;
  };
  recast: {
    timbreDivisor: number;
    skyResonance: number;
    mirroredWallsMinReflectivity: number;
    mirroredWallsDirectMultiplier: number;
    colorWeights: Record<BasePitch, number>;
  };
}

export interface LedgeDef {
  side: 'left' | 'right';
  y: number;
  width: number;
}

export interface SocketDef {
  id: number;
  x: number;
  y: number;
  kind: CrystalKind;
  pitch: BasePitch;
}

export interface ChamberDef {
  index: number;
  id: string;
  nameKey: string;
  pitch: BasePitch;
  sealHP: number;
  sealRequiredK: number;
  plainCrystalHP: number;
  plainShardYield: number;
  ledges: LedgeDef[];
  sockets: SocketDef[];
}

export interface CrystalArchetypeDef {
  kind: CrystalKind;
  radius: number;
  minRequiredK: number;
  strainMultiplier: number;
  emitsSympathy: boolean;
  mirrorReemitMultiplier?: number;
  hollowCapacityMultiplier?: number;
  hollowBurstMultiplier?: number;
  sealStages?: number;
  sealStageDropRatio?: number;
  lidRegrowRatePerSecond?: number;
}

export interface CrystalCatalog {
  resonanceTable: number[];
  archetypes: CrystalArchetypeDef[];
}

export interface StatEffectDef {
  stat: string;
  op: 'add' | 'mul' | 'set' | 'unlock';
  value: number;
}

export interface UpgradeDef {
  id: string;
  structure: string;
  nameKey: string;
  max: number;
  cost: {
    currency: Currency;
    base: number;
    growth: number;
    switchAtLevel?: number;
    switchCurrency?: Currency;
    secondaryCurrency?: Currency;
    secondaryBase?: number;
    secondaryGrowth?: number;
  };
  effects: StatEffectDef[];
  touches: string[];
  unlock: string;
}

export interface DiscoveryDef {
  id: string;
  captionKey: string;
}

export interface ContentDB {
  constants: ConstantsDef;
  chambers: ChamberDef[];
  crystals: CrystalCatalog;
  upgrades: UpgradeDef[];
  upgradesByID: Map<string, UpgradeDef>;
  discoveries: DiscoveryDef[];
  discoveriesByID: Map<string, DiscoveryDef>;
}

export function upgradeCostForLevel(def: UpgradeDef, level: number): number {
  return def.cost.base * Math.pow(def.cost.growth, level);
}

export function upgradeCurrencyForLevel(def: UpgradeDef, level: number): Currency {
  if (
    def.cost.switchAtLevel !== undefined &&
    def.cost.switchCurrency !== undefined &&
    level >= def.cost.switchAtLevel
  ) {
    return def.cost.switchCurrency;
  }
  return def.cost.currency;
}

export function upgradeSecondaryCostForLevel(
  def: UpgradeDef,
  level: number
): { currency: Currency; amount: number } | null {
  if (!def.cost.secondaryCurrency || def.cost.secondaryBase === undefined) {
    return null;
  }
  const growth = def.cost.secondaryGrowth ?? 1.0;
  return {
    currency: def.cost.secondaryCurrency,
    amount: def.cost.secondaryBase * Math.pow(growth, level)
  };
}

export interface Wave {
  id: number;
  origin: Vec2;
  birthTick: number;
  a0: number;
  decay: number;
  speed: number;
  pitch: Pitch;
  generation: number;
  hops: number;
  sourceKind: SourceKind;
  reflectionOrder: number;
  /** Optional boundary index (1 = Chamber 1->2, 2 = Chamber 2->3, ...) where aperture tau is waived. */
  apertureBypassBoundary?: number;
}

export function waveRadius(wave: Wave, ageSeconds: number): number {
  return wave.speed * ageSeconds;
}

export function waveAmplitude(wave: Wave, ageSeconds: number): number {
  return wave.a0 * Math.exp(-wave.decay * ageSeconds);
}

export interface CrystalState {
  socketID: number;
  chamberIndex: number;
  position: Vec2;
  pitch: Pitch;
  kind: CrystalKind;
  hp: number;
  maxHP: number;
  /** Stored A × R charge for Hollow crystals (Spec Section 4). */
  charge: number;
  yieldAmount: number;
  regrowTimer: number;
  isAlive: boolean;
}

export interface FloorBin {
  values: Partial<Record<Pitch, number>>;
}

export interface FloorHeightmap {
  binWidth: number;
  bins: FloorBin[];
}

export interface ShardParticle {
  id: number;
  position: Vec2;
  velocity: Vec2;
  pitch: Pitch;
  value: number;
}

export type MiteRole = 'carrier' | 'climber' | 'scraper';
export type MiteActivity = 'seeking' | 'returning' | 'stunned' | 'scraping';

export interface MiteState {
  id: number;
  x: number;
  y: number;
  role: MiteRole;
  state: MiteActivity;
  carriedPitch: Pitch | null;
  carriedAmount: number;
  stunRemaining: number;
  walkPhase: number;
  targetLedgeID: number | null;
  targetMossKey: string | null;
  scrapeProgress: number;
}

export interface StrikerState {
  beatTimer: number;
  beatConsumed: boolean;
  timeSinceLastBeat: number;
  timeSinceLastTouch: number;
  offbeatOffset: number;
  offbeatFiredThisCycle: boolean;
}

export interface PendingPylonEmission {
  remaining: number;
  a0: number;
  pitch: Pitch;
  hops: number;
  generation: number;
}

export interface PylonState {
  id: number;
  position: Vec2;
  delay: number;
  outputPitch: Pitch | null;
  refractoryRemaining: number;
  pendingEmissions: PendingPylonEmission[];
}

export interface PrismWallsState {
  left: boolean;
  right: boolean;
}

export interface MiteRoleTargets {
  climber: number;
  scraper: number;
}

export interface SecondaryBellState {
  id: number;
  position: Vec2;
  pitch: Pitch;
  retuneDullRemaining: number;
  ledgeID?: number;
}

export interface ForgeState {
  smeltPitchA: BasePitch;
  smeltPitchB: BasePitch;
  smeltQueue: number;
  smeltProgress: number;
  autoSmelt: boolean;
}

export interface LoomCell {
  active: boolean;
  accent: boolean;
}

export interface PealPatternData {
  name: string;
  /** Keyed by bellID ("0" = Great Bell, "1".."4" = Secondary Bells), each array has 8 steps. */
  rows: Record<number, LoomCell[]>;
}

export interface LoomState {
  enabled: boolean;
  currentStep: number;
  stepTimer: number;
  activePresetIndex: number | null;
  pattern: PealPatternData;
  customSlots: Array<PealPatternData | null>;
}

export interface PendingBellEcho {
  remaining: number;
  bellID: number;
  a0: number;
  pitch: Pitch;
}

export interface ListeningStatsSnapshot {
  shardsPerSecByPitch: Record<BasePitch, number>;
  kHistogram: { k1: number; k2: number; k3: number; k4Plus: number };
  topCrystals: Array<{ crystalID: number; pitch: Pitch; chamberIndex: number; damage: number }>;
  waveEnergy: number;
  energyThreshold: number;
}

export interface SavedPylonConfig {
  position: Vec2;
  delay: number;
  outputPitch: Pitch | null;
}

export interface RunStats {
  totalLidBreaks: number;
  fastestLidBreakSec: number | null;
  runElapsedSec: number;
}

export interface OfflineProgressReport {
  elapsedSeconds: number;
  clampedSeconds: number;
  efficiency: number;
  earnings: Record<BasePitch, number>;
  totalShards: number;
}

export const CURRENT_SCHEMA_VERSION = 5;

export interface GameState {
  schemaVersion: number;
  tick: number;
  rngStateHex: string;
  currencies: Record<Currency, number>;
  lifetimeCurrencies: Record<Currency, number>;
  runLifetimeCurrencies: Record<Currency, number>;
  upgradeLevels: Record<string, number>;
  timbrePerks: Record<string, number>;
  unlockedDiscoveries: string[];
  greatBellPitch: Pitch;
  retuneDullRemaining: number;
  humLevel: number;
  crescendoHoldTimer: number;
  crescendoRemaining: number;
  crescendoCooldownRemaining: number;
  prismWalls: PrismWallsState;
  nextWaveID: number;
  unlockedChambers: number;
  sealStages: Record<number, number>;
  lidBroken: boolean;
  recastCount: number;
  activeVariants: RecastVariant[];
  savedPylonLayout: SavedPylonConfig[];
  idleRatesByPitch: Record<BasePitch, number>;
  stats: RunStats;
  crystals: CrystalState[];
  floorHeightmap: FloorHeightmap;
  ledgePiles: Record<number, FloorBin>;
  mites: MiteState[];
  miteRoleTargets: MiteRoleTargets;
  striker: StrikerState;
  pylons: PylonState[];
  /** Active Damper Moss wall segments encoded as "left:<segIdx>" or "right:<segIdx>". */
  mossSegments: string[];
  mossSeeded: boolean;
  mossSpreadTimer: number;
  forge: ForgeState;
  secondaryBells: SecondaryBellState[];
  loom: LoomState;
  pendingBellEchoes: PendingBellEcho[];
}

export type PlayerCommand =
  | { type: 'strike'; bellID: number }
  | { type: 'buy'; upgradeID: string; count: BuyCount }
  | { type: 'retune'; bellID: number; pitch: Pitch }
  | { type: 'placePylon'; id: number; at: Vec2 }
  | { type: 'configurePylon'; id: number; delay?: number; pitch?: Pitch | null }
  | { type: 'setRoles'; carrier: number; climber: number; scraper: number }
  | { type: 'setStrikerOffset'; offset: number }
  | { type: 'togglePrismWall'; side: 'left' | 'right' }
  | { type: 'setSmeltRecipe'; pitchA: BasePitch; pitchB: BasePitch }
  | { type: 'queueSmelt'; count: BuyCount }
  | { type: 'setAutoSmelt'; enabled: boolean }
  | { type: 'setPeal'; pattern: PealPatternData }
  | { type: 'toggleLoomCell'; bellID: number; step: number; accentOnly?: boolean }
  | { type: 'loadPealPreset'; presetIndex: number }
  | { type: 'savePealSlot'; slotIndex: number }
  | { type: 'loadPealSlot'; slotIndex: number }
  | { type: 'toggleLoom'; enabled: boolean }
  | { type: 'recast'; variant?: RecastVariant };

export type GameEvent =
  | { type: 'waveSpawned'; wave: Wave }
  | { type: 'crystalHit'; crystalID: number; k: number; strain: number }
  | { type: 'crystalFractured'; crystalID: number; pitch: Pitch; yieldAmount: number; k: number }
  | { type: 'crystalBlocked'; crystalID: number; requiredK: number }
  | { type: 'hollowBurst'; crystalID: number; a0: number }
  | { type: 'sealStage'; chamber: number; stage: number }
  | { type: 'sealBlocked'; chamber: number; requiredK: number }
  | { type: 'lidBandBroken'; pitch: BasePitch; brokenCount: number }
  | { type: 'lidBroken'; elapsedSec: number }
  | { type: 'recastCompleted'; recastCount: number; timbreEarned: number; variant: RecastVariant }
  | {
      type: 'offlineProgressApplied';
      elapsedSeconds: number;
      efficiency: number;
      earnings: Record<BasePitch, number>;
    }
  | { type: 'trueStrike' }
  | { type: 'beat' }
  | { type: 'shardsBanked'; pitch: Pitch; amount: number }
  | { type: 'humChanged'; level: number }
  | { type: 'crescendoStarted' }
  | { type: 'crescendoEnded' }
  | { type: 'pylonRelayed'; pylonID: number; pitch: Pitch }
  | { type: 'mirrorReflected'; crystalID: number; pitch: Pitch }
  | { type: 'mitesStunned'; count: number }
  | { type: 'mossSpread'; segment: string }
  | { type: 'mossScraped'; segment: string; lichen: number; verdigrisBonus: number }
  | { type: 'alloySmelted'; amount: number }
  | { type: 'discovery'; id: string };

export function canAfford(cost: number, balance: number): boolean {
  if (!Number.isFinite(cost) || !Number.isFinite(balance) || cost < 0 || balance < 0) {
    return false;
  }
  return cost <= balance * (1 + 1e-9);
}
