import {
  applyCrystalStrain,
  ensureUnlockedChamberCrystals,
  seedChamber1Crystals,
  stepCrystalRegrow
} from './crystalSystem';
import { HumSystem } from './humSystem';
import { MiteSystem, setMiteRoles, syncMiteCount } from './miteSystem';
import {
  configurePylon,
  placePylon,
  PylonSystem,
  syncPylonCount
} from './pylonSystem';
import { SplitMix64 } from './rng';
import { computePileDampening, createEmptyHeightmap, ShardSystem } from './shardSystem';
import { StatSheet } from './statSheet';
import {
  checkM1Discoveries,
  evaluateManualStrike,
  strikerBeatProgress,
  tickStriker,
  unlockDiscovery
} from './strikerSystem';
import type {
  BuyCount,
  ContentDB,
  Currency,
  GameEvent,
  GameState,
  ListeningStatsSnapshot,
  PlayerCommand,
  ShardParticle,
  Wave
} from './types';
import {
  canAfford,
  CURRENCY_ORDER,
  CURRENT_SCHEMA_VERSION,
  PITCH_ORDER,
  upgradeCostForLevel,
  upgradeCurrencyForLevel
} from './types';
import { WaveSystem } from './waveSystem';

export function createInitialGameState(content: ContentDB, seed: bigint | number = 1n): GameState {
  const currencies = {} as Record<Currency, number>;
  const lifetimeCurrencies = {} as Record<Currency, number>;
  for (const c of CURRENCY_ORDER) {
    currencies[c] = 0;
    lifetimeCurrencies[c] = 0;
  }

  const rng = new SplitMix64(seed);
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tick: 0,
    rngStateHex: rng.getStateHex(),
    currencies,
    lifetimeCurrencies,
    upgradeLevels: {},
    unlockedDiscoveries: [],
    greatBellPitch: 'quartz',
    retuneDullRemaining: 0,
    humLevel: 0,
    crescendoHoldTimer: 0,
    crescendoRemaining: 0,
    crescendoCooldownRemaining: 0,
    prismWalls: { left: false, right: false },
    nextWaveID: 1,
    unlockedChambers: 1,
    sealStages: {},
    crystals: seedChamber1Crystals(content),
    floorHeightmap: createEmptyHeightmap(
      content.constants.world.width,
      content.constants.shards.heightmapBinWidth
    ),
    ledgePiles: {},
    mites: [],
    miteRoleTargets: { climber: 0, scraper: 0 },
    striker: {
      beatTimer: 0,
      beatConsumed: false,
      timeSinceLastBeat: 0,
      timeSinceLastTouch: 0,
      offbeatOffset: 0.5,
      offbeatFiredThisCycle: false
    },
    pylons: []
  };
}

/**
 * Pure TypeScript fixed-timestep 60 Hz simulation engine (Spec Section 10).
 */
export class Simulation {
  static readonly fixedTickRate = 60;
  static readonly fixedDeltaTime = 1 / 60;

  readonly content: ContentDB;
  private state: GameState;
  private rng: SplitMix64;
  private cachedStats: StatSheet;
  private readonly waveSystem = new WaveSystem();
  private readonly shardSystem = new ShardSystem();
  private readonly miteSystem = new MiteSystem();
  private readonly humSystem = new HumSystem();
  private readonly pylonSystem = new PylonSystem();

  constructor(content: ContentDB, state?: GameState) {
    this.content = content;
    this.state = state ? structuredClone(state) : createInitialGameState(content);
    this.normalizeState();
    this.rng = SplitMix64.fromStateHex(this.state.rngStateHex);
    this.cachedStats = new StatSheet(content, this.state.upgradeLevels);

    if (this.state.crystals.length === 0) {
      this.state.crystals = seedChamber1Crystals(content);
    }
    ensureUnlockedChamberCrystals(this.state, content);

    if (this.state.floorHeightmap.bins.length === 0) {
      this.state.floorHeightmap = createEmptyHeightmap(
        content.constants.world.width,
        content.constants.shards.heightmapBinWidth
      );
    }
    syncMiteCount(this.state, this.cachedStats, content.constants);
    syncPylonCount(this.state, this.cachedStats, content);
  }

  private normalizeState(): void {
    if (!this.state.sealStages) this.state.sealStages = {};
    if (typeof this.state.retuneDullRemaining !== 'number') this.state.retuneDullRemaining = 0;
    if (typeof this.state.crescendoHoldTimer !== 'number') this.state.crescendoHoldTimer = 0;
    if (typeof this.state.crescendoRemaining !== 'number') this.state.crescendoRemaining = 0;
    if (typeof this.state.crescendoCooldownRemaining !== 'number') {
      this.state.crescendoCooldownRemaining = 0;
    }
    if (!this.state.prismWalls) this.state.prismWalls = { left: false, right: false };
    if (!this.state.ledgePiles) this.state.ledgePiles = {};
    if (!this.state.miteRoleTargets) this.state.miteRoleTargets = { climber: 0, scraper: 0 };
    if (!this.state.pylons) this.state.pylons = [];
    for (const m of this.state.mites) {
      if (typeof m.y !== 'number') m.y = 0;
      if (m.targetLedgeID === undefined) m.targetLedgeID = null;
    }
    if (typeof this.state.striker.offbeatOffset !== 'number') {
      this.state.striker.offbeatOffset = 0.5;
    }
    if (typeof this.state.striker.offbeatFiredThisCycle !== 'boolean') {
      this.state.striker.offbeatFiredThisCycle = false;
    }
  }

  get snapshot(): GameState {
    this.state.rngStateHex = this.rng.getStateHex();
    return this.state;
  }

  get stats(): StatSheet {
    return this.cachedStats;
  }

  get activeWaves(): readonly Wave[] {
    return this.waveSystem.activeWaves;
  }

  topWavesForRendering(limit: number): Wave[] {
    return this.waveSystem.topWavesForRendering(limit, this.state.tick, Simulation.fixedDeltaTime);
  }

  get airborneShards(): readonly ShardParticle[] {
    return this.shardSystem.airborneShards;
  }

  get pileDampeningFactor(): number {
    return computePileDampening(this.state.floorHeightmap, this.cachedStats, this.content.constants);
  }

  get strikerBeatProgress(): number {
    return strikerBeatProgress(this.state, this.cachedStats, this.content.constants);
  }

  get listeningStats(): ListeningStatsSnapshot {
    return this.humSystem.getStatsSnapshot(this.state.tick);
  }

  step(commands: readonly PlayerCommand[] = []): GameEvent[] {
    const events: GameEvent[] = [];
    const dt = Simulation.fixedDeltaTime;

    for (const cmd of commands) {
      this.handleCommand(cmd, events);
    }

    if (this.state.retuneDullRemaining > 0) {
      this.state.retuneDullRemaining = Math.max(0, this.state.retuneDullRemaining - dt);
    }

    if (tickStriker(this.state, this.cachedStats, this.content.constants, dt, events)) {
      this.spawnGreatBellWave(1.0, events);
    }

    // Pylon relay absorption & delayed emissions
    const pylonEmissions = this.pylonSystem.step(
      this.state,
      this.cachedStats,
      this.content,
      this.waveSystem.activeWaves,
      dt,
      events
    );
    for (const em of pylonEmissions) {
      this.waveSystem.spawnWave(
        em.position,
        em.a0,
        em.pitch,
        'pylon',
        this.state,
        this.cachedStats,
        this.content,
        events,
        dt,
        em.generation,
        em.hops,
        em.apertureBypassBoundary
      );
    }

    // Wave -> crystal hits + immediate Mirror crystal reflections
    const { applications: strainHits, mirrorEmissions } = this.waveSystem.step(
      this.state,
      this.cachedStats,
      this.content,
      dt
    );

    for (const m of mirrorEmissions) {
      const spawned = this.waveSystem.spawnWave(
        m.position,
        m.a0,
        m.pitch,
        'mirror',
        this.state,
        this.cachedStats,
        this.content,
        events,
        dt,
        m.generation,
        m.hops
      );
      if (spawned) {
        events.push({ type: 'mirrorReflected', crystalID: m.crystalID, pitch: m.pitch });
      }
    }

    const sympathyUnlocked = this.cachedStats.isUnlocked('feature.sympathy');
    const sympathyRatio = this.cachedStats.value('wave.sympathy_ratio');
    const maxGen = Math.floor(this.cachedStats.value('wave.max_generation'));

    for (const hit of strainHits) {
      const outcome = applyCrystalStrain(hit, this.state, this.cachedStats, this.content, events);
      for (const drop of outcome.shardDrops) {
        this.shardSystem.spawnShards(
          drop.position,
          drop.pitch,
          drop.amount,
          this.content.constants,
          this.rng
        );
      }

      // Sympathetic re-emission (Spec Section 3, D-010)
      if (sympathyUnlocked && sympathyRatio > 0 && outcome.sympathySource) {
        const nextGen = outcome.sympathySource.maxGeneration + 1;
        if (nextGen <= maxGen) {
          this.waveSystem.spawnWave(
            outcome.sympathySource.position,
            outcome.sympathySource.strain * sympathyRatio,
            outcome.sympathySource.pitch,
            'crystal',
            this.state,
            this.cachedStats,
            this.content,
            events,
            dt,
            nextGen,
            0
          );
        }
      }
    }

    stepCrystalRegrow(this.state, dt);
    this.shardSystem.step(
      this.state,
      this.cachedStats,
      this.content,
      this.waveSystem.activeWaves,
      dt,
      events
    );
    this.miteSystem.step(
      this.state,
      this.cachedStats,
      this.content,
      this.waveSystem.activeWaves,
      dt,
      events
    );
    this.humSystem.step(
      this.state,
      this.cachedStats,
      this.content,
      this.waveSystem.activeWaves,
      dt,
      events
    );
    this.waveSystem.expireWaves(this.state.tick + 1, this.content, dt);
    checkM1Discoveries(this.state, events);
    this.humSystem.recordEvents(this.state, events);

    this.state.tick += 1;
    this.state.rngStateHex = this.rng.getStateHex();
    return events;
  }

  /** Computes a stable 64-bit FNV-1a hash of the serialized state for determinism tests. */
  deterministicHash(): string {
    const json = JSON.stringify(this.snapshot);
    let hash = 0xcbf29ce484222325n;
    const mask = (1n << 64n) - 1n;
    for (let i = 0; i < json.length; i++) {
      hash ^= BigInt(json.charCodeAt(i) & 0xff);
      hash = (hash * 0x00000100000001b3n) & mask;
    }
    return hash.toString(16);
  }

  private handleCommand(cmd: PlayerCommand, events: GameEvent[]): void {
    switch (cmd.type) {
      case 'strike': {
        if (cmd.bellID !== 0) return;
        unlockDiscovery('discovery.first_strike', this.state, events);
        const mult = evaluateManualStrike(
          this.state,
          this.cachedStats,
          this.content.constants,
          events
        );
        this.spawnGreatBellWave(mult, events);
        break;
      }
      case 'buy':
        this.handleBuy(cmd.upgradeID, cmd.count);
        break;
      case 'retune': {
        if (cmd.bellID !== 0) return;
        const pIdx = PITCH_ORDER.indexOf(cmd.pitch);
        if (pIdx < 0 || pIdx >= this.state.unlockedChambers) return;
        if (this.state.greatBellPitch !== cmd.pitch) {
          this.state.greatBellPitch = cmd.pitch;
          this.state.retuneDullRemaining = this.content.constants.tuning.retuneDullDuration;
        }
        break;
      }
      case 'placePylon':
        placePylon(this.state, this.content, cmd.id, cmd.at);
        break;
      case 'configurePylon':
        configurePylon(this.state, this.cachedStats, this.content, cmd.id, cmd.delay, cmd.pitch);
        break;
      case 'setRoles':
        setMiteRoles(this.state, this.cachedStats, cmd.climber, cmd.scraper);
        break;
      case 'setStrikerOffset':
        if (this.cachedStats.isUnlocked('feature.striker_offbeat') && Number.isFinite(cmd.offset)) {
          this.state.striker.offbeatOffset = Math.min(Math.max(cmd.offset, 0.1), 0.9);
        }
        break;
      case 'togglePrismWall': {
        const slots = Math.floor(this.cachedStats.value('wall.prism_slots'));
        if (slots <= 0) return;
        const nextVal = !this.state.prismWalls[cmd.side];
        if (!nextVal) {
          this.state.prismWalls[cmd.side] = false;
        } else {
          const activeCount =
            (this.state.prismWalls.left ? 1 : 0) + (this.state.prismWalls.right ? 1 : 0);
          if (activeCount < slots) {
            this.state.prismWalls[cmd.side] = true;
          } else if (slots === 1) {
            // Switch the single Prism slot to the requested wall
            this.state.prismWalls.left = cmd.side === 'left';
            this.state.prismWalls.right = cmd.side === 'right';
          }
        }
        break;
      }
    }
  }

  private spawnGreatBellWave(multiplier: number, events: GameEvent[]): void {
    const dullMult =
      this.state.retuneDullRemaining > 0 ? this.content.constants.tuning.retuneDullMultiplier : 1.0;
    const rawA0 =
      this.cachedStats.value('bell.great.a0') * this.pileDampeningFactor * multiplier * dullMult;
    this.waveSystem.spawnWave(
      { x: this.content.constants.world.bellX, y: 0 },
      rawA0,
      this.state.greatBellPitch,
      'bell',
      this.state,
      this.cachedStats,
      this.content,
      events,
      Simulation.fixedDeltaTime,
      0,
      0
    );
  }

  private handleBuy(upgradeID: string, count: BuyCount): void {
    const def = this.content.upgradesByID.get(upgradeID);
    if (!def) return;
    if (def.unlock && !this.state.unlockedDiscoveries.includes(def.unlock)) return;

    const currentLevel = this.state.upgradeLevels[upgradeID] ?? 0;
    if (currentLevel >= def.max) return;

    const targetPurchases =
      count === 'one'
        ? 1
        : count === 'ten'
          ? Math.min(10, def.max - currentLevel)
          : def.max - currentLevel;

    let level = currentLevel;
    let purchased = 0;

    while (purchased < targetPurchases && level < def.max) {
      const cost = upgradeCostForLevel(def, level);
      const currency = upgradeCurrencyForLevel(def, level);
      const balance = this.state.currencies[currency] ?? 0;
      if (canAfford(cost, balance)) {
        this.state.currencies[currency] = Math.max(0, balance - cost);
        level += 1;
        purchased += 1;
      } else {
        break;
      }
    }

    if (purchased > 0) {
      this.state.upgradeLevels[upgradeID] = level;
      this.cachedStats = new StatSheet(this.content, this.state.upgradeLevels);
      syncMiteCount(this.state, this.cachedStats, this.content.constants);
      syncPylonCount(this.state, this.cachedStats, this.content);
    }
  }
}
