export type Pitch = 'quartz' | 'amber' | 'cobalt' | 'verdigris' | 'violet';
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

export const PITCH_ORDER: readonly Pitch[] = ['quartz', 'amber', 'cobalt', 'verdigris', 'violet'];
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
  return PITCH_ORDER.indexOf(pitch);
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
  };
  hum: {
    thresholdBellMultiplier: number;
    riseRate: number;
    fallRate: number;
    baseMaxYieldBonus: number;
    crescendoHoldTime: number;
    crescendoDuration: number;
    crescendoCooldown: number;
    crescendoAmplitudeMultiplier: number;
    crescendoDecayMultiplier: number;
    crescendoGammaBonus: number;
  };
  offline: {
    capSeconds: number;
    baseEfficiency: number;
    idleThresholdSeconds: number;
    rollingWindowSeconds: number;
    fallbackRateMultiplier: number;
  };
}

export interface SocketDef {
  id: number;
  x: number;
  y: number;
  kind: CrystalKind;
  pitch: Pitch;
}

export interface ChamberDef {
  index: number;
  id: string;
  nameKey: string;
  pitch: Pitch;
  sealHP: number;
  sealRequiredK: number;
  plainCrystalHP: number;
  plainShardYield: number;
  sockets: SocketDef[];
}

export interface CrystalArchetypeDef {
  kind: CrystalKind;
  radius: number;
  minRequiredK: number;
  strainMultiplier: number;
  emitsSympathy: boolean;
  sealStages?: number;
  sealStageDropRatio?: number;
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

export type MiteActivity = 'seeking' | 'returning' | 'stunned';

export interface MiteState {
  id: number;
  x: number;
  role: 'carrier';
  state: MiteActivity;
  carriedPitch: Pitch | null;
  carriedAmount: number;
  stunRemaining: number;
  walkPhase: number;
}

export interface StrikerState {
  beatTimer: number;
  beatConsumed: boolean;
  timeSinceLastBeat: number;
  timeSinceLastTouch: number;
}

export const CURRENT_SCHEMA_VERSION = 2;

export interface GameState {
  schemaVersion: number;
  tick: number;
  rngStateHex: string;
  currencies: Record<Currency, number>;
  lifetimeCurrencies: Record<Currency, number>;
  upgradeLevels: Record<string, number>;
  unlockedDiscoveries: string[];
  greatBellPitch: Pitch;
  humLevel: number;
  nextWaveID: number;
  unlockedChambers: number;
  sealStages: Record<number, number>;
  crystals: CrystalState[];
  floorHeightmap: FloorHeightmap;
  mites: MiteState[];
  striker: StrikerState;
}

export type PlayerCommand =
  | { type: 'strike'; bellID: number }
  | { type: 'buy'; upgradeID: string; count: BuyCount }
  | { type: 'retune'; bellID: number; pitch: Pitch };

export type GameEvent =
  | { type: 'waveSpawned'; wave: Wave }
  | { type: 'crystalHit'; crystalID: number; k: number; strain: number }
  | { type: 'crystalFractured'; crystalID: number; pitch: Pitch; yieldAmount: number; k: number }
  | { type: 'sealStage'; chamber: number; stage: number }
  | { type: 'sealBlocked'; chamber: number; requiredK: number }
  | { type: 'trueStrike' }
  | { type: 'beat' }
  | { type: 'shardsBanked'; pitch: Pitch; amount: number }
  | { type: 'mitesStunned'; count: number }
  | { type: 'discovery'; id: string };

export function canAfford(cost: number, balance: number): boolean {
  if (!Number.isFinite(cost) || !Number.isFinite(balance) || cost < 0 || balance < 0) {
    return false;
  }
  return cost <= balance * (1 + 1e-9);
}
