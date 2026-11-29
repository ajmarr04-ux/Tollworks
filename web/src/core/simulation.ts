import {
  applyCrystalStrain,
  ensureUnlockedChamberCrystals,
  handleHollowBurst,
  seedChamber1Crystals,
  stepCrystalRegrow,
  stepLidRegrow
} from './crystalSystem';
import {
  computeSecondaryBellA0,
  createDefaultForgeState,
  ForgeSystem,
  queueSmelt,
  setSmeltRecipe,
  syncSecondaryBells
} from './forgeSystem';
import { HumSystem } from './humSystem';
import {
  clonePealPattern,
  createDefaultLoomState,
  loadPealPreset,
  loadPealSlot,
  savePealSlot,
  tickPealLoom,
  toggleLoomCell
} from './loomSystem';
import { MiteSystem, setMiteRoles, syncMiteCount } from './miteSystem';
import { MossSystem } from './mossSystem';
import { applyOfflineProgress, OfflineRateTracker } from './offlineSystem';
import {
  configurePylon,
  placePylon,
  PylonSystem,
  syncPylonCount
} from './pylonSystem';
import {
  computePendingTimbre,
  createZeroBasePitchRecord,
  performRecast
} from './recastSystem';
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
  OfflineProgressReport,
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
  upgradeCurrencyForLevel,
  upgradeSecondaryCostForLevel
} from './types';
import { WaveSystem } from './waveSystem';

export function createInitialGameState(content: ContentDB, seed: bigint | number = 1n): GameState {
  const currencies = {} as Record<Currency, number>;
  const lifetimeCurrencies = {} as Record<Currency, number>;
  const runLifetimeCurrencies = {} as Record<Currency, number>;
  for (const c of CURRENCY_ORDER) {
    currencies[c] = 0;
    lifetimeCurrencies[c] = 0;
    runLifetimeCurrencies[c] = 0;
  }

  const rng = new SplitMix64(seed);
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tick: 0,
    rngStateHex: rng.getStateHex(),
    currencies,
    lifetimeCurrencies,
    runLifetimeCurrencies,
    upgradeLevels: {},
    timbrePerks: {},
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
    lidBroken: false,
    recastCount: 0,
    activeVariants: [],
    savedPylonLayout: [],
    idleRatesByPitch: createZeroBasePitchRecord(),
    stats: {
      totalLidBreaks: 0,
      fastestLidBreakSec: null,
      runElapsedSec: 0
    },
    crystals: seedChamber1Crystals(content, 0),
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
    pylons: [],
    mossSegments: [],
    mossSeeded: false,
    mossSpreadTimer: 0,
    forge: createDefaultForgeState(),
    secondaryBells: [],
    loom: createDefaultLoomState(),
    pendingBellEchoes: []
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
  private readonly mossSystem = new MossSystem();
  private readonly forgeSystem = new ForgeSystem();
  private readonly offlineTracker = new OfflineRateTracker();

  constructor(content: ContentDB, state?: GameState) {
    this.content = content;
    this.state = state ? structuredClone(state) : createInitialGameState(content);
    this.normalizeState();
    this.rng = SplitMix64.fromStateHex(this.state.rngStateHex);
    this.cachedStats = new StatSheet(content, this.state.upgradeLevels, this.state.timbrePerks);

    if (this.state.crystals.length === 0) {
      this.state.crystals = seedChamber1Crystals(content, this.state.recastCount);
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
    syncSecondaryBells(this.state, this.cachedStats, content);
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
    for (const c of this.state.crystals) {
      if (typeof c.charge !== 'number') c.charge = 0;
    }
    for (const m of this.state.mites) {
      if (typeof m.y !== 'number') m.y = 0;
      if (m.targetLedgeID === undefined) m.targetLedgeID = null;
      if (m.targetMossKey === undefined) m.targetMossKey = null;
      if (typeof m.scrapeProgress !== 'number') m.scrapeProgress = 0;
    }
    if (typeof this.state.striker.offbeatOffset !== 'number') {
      this.state.striker.offbeatOffset = 0.5;
    }
    if (typeof this.state.striker.offbeatFiredThisCycle !== 'boolean') {
      this.state.striker.offbeatFiredThisCycle = false;
    }
    if (!Array.isArray(this.state.mossSegments)) this.state.mossSegments = [];
    if (typeof this.state.mossSeeded !== 'boolean') this.state.mossSeeded = false;
    if (typeof this.state.mossSpreadTimer !== 'number') this.state.mossSpreadTimer = 0;
    if (!this.state.forge) this.state.forge = createDefaultForgeState();
    if (!Array.isArray(this.state.secondaryBells)) this.state.secondaryBells = [];
    if (!this.state.loom) this.state.loom = createDefaultLoomState();
    if (!Array.isArray(this.state.pendingBellEchoes)) this.state.pendingBellEchoes = [];
    if (!this.state.runLifetimeCurrencies) {
      this.state.runLifetimeCurrencies = { ...this.state.lifetimeCurrencies };
    }
    if (!this.state.timbrePerks) this.state.timbrePerks = {};
    if (typeof this.state.lidBroken !== 'boolean') this.state.lidBroken = false;
    if (typeof this.state.recastCount !== 'number') this.state.recastCount = 0;
    if (!Array.isArray(this.state.activeVariants)) this.state.activeVariants = [];
    if (!Array.isArray(this.state.savedPylonLayout)) this.state.savedPylonLayout = [];
    if (!this.state.idleRatesByPitch) this.state.idleRatesByPitch = createZeroBasePitchRecord();
    if (!this.state.stats) {
      this.state.stats = {
        totalLidBreaks: this.state.lidBroken ? 1 : 0,
        fastestLidBreakSec: null,
        runElapsedSec: this.state.tick / Simulation.fixedTickRate
      };
    }
  }

  get snapshot(): GameState {
    this.state.rngStateHex = this.rng.getStateHex();
    return this.state;
  }

  get stats(): StatSheet {
    return this.cachedStats;
  }

  get pendingTimbre(): number {
    return computePendingTimbre(this.state, this.content);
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

  applyOfflineElapsed(elapsedSeconds: number): OfflineProgressReport {
    return applyOfflineProgress(this.state, this.cachedStats, this.content, elapsedSeconds);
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

    // Twin Strike delayed echo waves (Spec Section 5.1: 0.06 s after True Strike)
    if (this.state.pendingBellEchoes.length > 0) {
      const remainingEchoes = [];
      for (const echo of this.state.pendingBellEchoes) {
        echo.remaining -= dt;
        if (echo.remaining <= 1e-9) {
          this.waveSystem.spawnWave(
            { x: this.content.constants.world.bellX, y: 0 },
            echo.a0,
            echo.pitch,
            'bell',
            this.state,
            this.cachedStats,
            this.content,
            events,
            dt,
            0,
            0
          );
        } else {
          remainingEchoes.push(echo);
        }
      }
      this.state.pendingBellEchoes = remainingEchoes;
    }

    // Peal Loom sequencer (when unlocked & enabled) or Striker Arm
    if (this.cachedStats.isUnlocked('feature.peal_loom') && this.state.loom.enabled) {
      const loomStrikes = tickPealLoom(this.state, this.cachedStats, this.content, dt, events);
      for (const s of loomStrikes) {
        if (s.bellID === 0) {
          this.spawnGreatBellWave(s.amplitudeMultiplier, events);
        } else {
          this.spawnSecondaryBellWave(s.bellID, s.amplitudeMultiplier, events);
        }
      }
    } else if (tickStriker(this.state, this.cachedStats, this.content.constants, dt, events)) {
      this.spawnGreatBellWave(1.0, events);
      // D-016: before Peal Loom unlocks, cast secondary bells strike alongside the Striker beat
      for (const bell of this.state.secondaryBells) {
        this.spawnSecondaryBellWave(bell.id, 1.0, events);
      }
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

    // Wave -> crystal hits + immediate Mirror reflections + Hollow bursts
    const { applications: strainHits, mirrorEmissions, hollowBursts } = this.waveSystem.step(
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

    for (const burst of hollowBursts) {
      this.waveSystem.spawnWave(
        burst.position,
        burst.a0,
        'verdigris',
        'hollow',
        this.state,
        this.cachedStats,
        this.content,
        events,
        dt,
        0,
        0
      );
      const drop = handleHollowBurst(burst, this.state, this.cachedStats, this.content, events);
      if (drop) {
        this.shardSystem.spawnShards(
          drop.position,
          drop.pitch,
          drop.amount,
          this.content.constants,
          this.rng
        );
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

    stepCrystalRegrow(this.state, this.content, dt);
    stepLidRegrow(this.state, this.content, dt);
    this.mossSystem.step(this.state, this.cachedStats, this.content, this.rng, dt, events);
    this.forgeSystem.step(this.state, this.cachedStats, this.content, dt, events);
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
    this.offlineTracker.recordTick(this.state, this.content, events, Simulation.fixedTickRate);

    this.state.stats.runElapsedSec += dt;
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
        if (cmd.bellID === 0) {
          unlockDiscovery('discovery.first_strike', this.state, events);
          const eventsBefore = events.length;
          const mult = evaluateManualStrike(
            this.state,
            this.cachedStats,
            this.content.constants,
            events
          );
          const wave = this.spawnGreatBellWave(mult, events);
          const wasTrueStrike = events
            .slice(eventsBefore)
            .some((e) => e.type === 'trueStrike');
          // Twin Strike (Spec Section 5.1): True Strike emits an echo wave 0.06 s later (k = 2)
          if (wasTrueStrike && wave && this.cachedStats.isUnlocked('feature.twin_strike')) {
            const dullMult =
              this.state.retuneDullRemaining > 0
                ? this.content.constants.tuning.retuneDullMultiplier
                : 1.0;
            const rawA0 =
              this.cachedStats.value('bell.great.a0') *
              this.pileDampeningFactor *
              mult *
              dullMult;
            this.state.pendingBellEchoes.push({
              remaining: this.content.constants.striker.twinStrikeDelay,
              bellID: 0,
              a0: rawA0,
              pitch: this.state.greatBellPitch
            });
          }
        } else {
          this.spawnSecondaryBellWave(cmd.bellID, 1.0, events);
        }
        break;
      }
      case 'buy':
        this.handleBuy(cmd.upgradeID, cmd.count);
        break;
      case 'retune': {
        if (cmd.pitch === 'sky') {
          if (!this.cachedStats.isUnlocked('feature.sky_pitch')) return;
        } else {
          const pIdx = PITCH_ORDER.indexOf(cmd.pitch);
          if (pIdx < 0 || pIdx >= this.state.unlockedChambers) return;
        }
        if (cmd.bellID === 0) {
          if (this.state.greatBellPitch !== cmd.pitch) {
            this.state.greatBellPitch = cmd.pitch;
            this.state.retuneDullRemaining = this.content.constants.tuning.retuneDullDuration;
          }
        } else {
          const sec = this.state.secondaryBells.find((b) => b.id === cmd.bellID);
          if (sec && sec.pitch !== cmd.pitch) {
            sec.pitch = cmd.pitch;
            sec.retuneDullRemaining = this.content.constants.tuning.retuneDullDuration;
          }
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
            this.state.prismWalls.left = cmd.side === 'left';
            this.state.prismWalls.right = cmd.side === 'right';
          }
        }
        break;
      }
      case 'setSmeltRecipe':
        setSmeltRecipe(this.state, cmd.pitchA, cmd.pitchB);
        break;
      case 'queueSmelt':
        queueSmelt(this.state, this.content, cmd.count);
        break;
      case 'setAutoSmelt':
        this.state.forge.autoSmelt = Boolean(cmd.enabled);
        break;
      case 'setPeal':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          this.state.loom.pattern = clonePealPattern(cmd.pattern);
          this.state.loom.activePresetIndex = null;
        }
        break;
      case 'toggleLoomCell':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          toggleLoomCell(this.state, this.cachedStats, cmd.bellID, cmd.step, cmd.accentOnly);
        }
        break;
      case 'loadPealPreset':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          loadPealPreset(this.state, cmd.presetIndex);
        }
        break;
      case 'savePealSlot':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          savePealSlot(this.state, cmd.slotIndex);
        }
        break;
      case 'loadPealSlot':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          loadPealSlot(this.state, cmd.slotIndex);
        }
        break;
      case 'toggleLoom':
        if (this.cachedStats.isUnlocked('feature.peal_loom')) {
          this.state.loom.enabled = Boolean(cmd.enabled);
        }
        break;
      case 'recast': {
        const outcome = performRecast(
          this.state,
          this.content,
          this.cachedStats,
          events,
          cmd.variant
        );
        if (outcome) {
          this.waveSystem.clear();
          this.shardSystem.clear();
          this.pylonSystem.clear();
          this.offlineTracker.clear();
          this.cachedStats = new StatSheet(
            this.content,
            this.state.upgradeLevels,
            this.state.timbrePerks
          );
          ensureUnlockedChamberCrystals(this.state, this.content);
          syncMiteCount(this.state, this.cachedStats, this.content.constants);
          syncPylonCount(this.state, this.cachedStats, this.content);
          syncSecondaryBells(this.state, this.cachedStats, this.content);
        }
        break;
      }
    }
  }

  private spawnGreatBellWave(multiplier: number, events: GameEvent[]): Wave | null {
    const dullMult =
      this.state.retuneDullRemaining > 0 ? this.content.constants.tuning.retuneDullMultiplier : 1.0;
    const rawA0 =
      this.cachedStats.value('bell.great.a0') * this.pileDampeningFactor * multiplier * dullMult;
    return this.waveSystem.spawnWave(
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

  private spawnSecondaryBellWave(
    bellID: number,
    multiplier: number,
    events: GameEvent[]
  ): Wave | null {
    const bell = this.state.secondaryBells.find((b) => b.id === bellID);
    if (!bell) return null;
    const rawA0 =
      computeSecondaryBellA0(bell, this.state, this.cachedStats, this.content) * multiplier;
    return this.waveSystem.spawnWave(
      bell.position,
      rawA0,
      bell.pitch,
      'secondaryBell',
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
    const isFontPerk = def.structure === 'font';
    if (isFontPerk) {
      if (!this.state.unlockedDiscoveries.includes(def.unlock) && this.state.recastCount === 0) {
        return;
      }
    } else if (def.unlock && !this.state.unlockedDiscoveries.includes(def.unlock)) {
      return;
    }

    const levelMap = isFontPerk ? this.state.timbrePerks : this.state.upgradeLevels;
    const currentLevel = levelMap[upgradeID] ?? 0;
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
      const secondary = upgradeSecondaryCostForLevel(def, level);
      const secondaryBalance = secondary ? (this.state.currencies[secondary.currency] ?? 0) : 0;

      const primaryOK = canAfford(cost, balance);
      const secondaryOK = !secondary || canAfford(secondary.amount, secondaryBalance);

      if (primaryOK && secondaryOK) {
        this.state.currencies[currency] = Math.max(0, balance - cost);
        if (secondary) {
          this.state.currencies[secondary.currency] = Math.max(
            0,
            secondaryBalance - secondary.amount
          );
        }
        level += 1;
        purchased += 1;
      } else {
        break;
      }
    }

    if (purchased > 0) {
      levelMap[upgradeID] = level;
      this.cachedStats = new StatSheet(
        this.content,
        this.state.upgradeLevels,
        this.state.timbrePerks
      );
      syncMiteCount(this.state, this.cachedStats, this.content.constants);
      syncPylonCount(this.state, this.cachedStats, this.content);
      syncSecondaryBells(this.state, this.cachedStats, this.content);
    }
  }
}
