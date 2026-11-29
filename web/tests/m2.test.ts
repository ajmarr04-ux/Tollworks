import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { SEAL_1_SOCKET_ID } from '../src/core/crystalSystem';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { StatSheet } from '../src/core/statSheet';
import type { GameState } from '../src/core/types';
import { CURRENT_SCHEMA_VERSION } from '../src/core/types';
import { expandWaveImages } from '../src/core/waveSystem';
import { migrateGameState, SaveManager } from '../src/persistence/SaveManager';

const content = loadContentDB();

describe('Tollworks WebCore M2 — First Interlocks', () => {
  it('applies D-009 level-1 unlock baselines for Echo, Sympathy, and Floor Tremor', () => {
    const base = new StatSheet(content, {});
    expect(base.value('wall.reflectivity')).toBe(0);
    expect(base.value('wave.sympathy_ratio')).toBe(0);
    expect(base.value('shard.tremor_kappa')).toBe(0);

    const lvl1 = new StatSheet(content, {
      'polish.walls': 1,
      'bell.sympathetic_stone': 1,
      'bell.floor_tremor': 1
    });
    expect(lvl1.value('wall.reflectivity')).toBeCloseTo(0.3, 6);
    expect(lvl1.value('wave.sympathy_ratio')).toBeCloseTo(0.2, 6);
    expect(lvl1.value('shard.tremor_kappa')).toBeCloseTo(6.0, 6);

    const maxed = new StatSheet(content, {
      'polish.walls': 9,
      'bell.sympathetic_stone': 9,
      'bell.floor_tremor': 2
    });
    expect(maxed.value('wall.reflectivity')).toBeCloseTo(0.86, 6);
    expect(maxed.value('wave.sympathy_ratio')).toBeCloseTo(0.6, 6);
    expect(maxed.value('shard.tremor_kappa')).toBeCloseTo(7.5, 6);
  });

  it('computes method-of-images Echo positions and triggers k=2 interference on Socket 101 from a single strike', () => {
    const state = createInitialGameState(content, 101n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.polishing_rig');
    state.upgradeLevels['polish.walls'] = 1; // rho = 0.30, order 1
    state.upgradeLevels['bell.heavier_clapper'] = 8; // strong enough to fracture Socket 101 in one k=2 window

    const sim = new Simulation(content, state);
    const strikeEvents = sim.step([{ type: 'strike', bellID: 0 }]);
    const waveEv = strikeEvents.find((e) => e.type === 'waveSpawned');
    expect(waveEv?.type).toBe('waveSpawned');
    if (waveEv && waveEv.type === 'waveSpawned') {
      const images = expandWaveImages(waveEv.wave, content.constants.world.width, 0.3);
      expect(images).toHaveLength(3);
      expect(images[1].origin).toEqual({ x: -195, y: 0 });
      expect(images[2].origin).toEqual({ x: 585, y: 0 });
      expect(images[1].ampMultiplier).toBeCloseTo(0.3, 6);
    }

    let hitK = 0;
    let sawInterferenceDiscovery = false;
    for (let t = 0; t < 120; t++) {
      const events = sim.step();
      for (const ev of events) {
        if (ev.type === 'crystalHit' && ev.crystalID === 101) {
          hitK = Math.max(hitK, ev.k);
        }
        if (ev.type === 'discovery' && ev.id === 'discovery.first_interference') {
          sawInterferenceDiscovery = true;
        }
      }
    }

    expect(hitK).toBe(2);
    expect(sawInterferenceDiscovery).toBe(true);
  });

  it('applies exact interference exponent math: k=1 neutral, k=3 at gamma=2.0 gives 3x', () => {
    const state = createInitialGameState(content, 202n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.seal1_broken');
    // Phase Lock lvl 7 raises gamma from 1.3 -> 2.0
    state.upgradeLevels['tuning.phase_lock'] = 7;

    const sim = new Simulation(content, state);
    expect(sim.stats.value('interference.gamma')).toBeCloseTo(2.0, 6);

    // Fire 3 bell strikes spaced by 2 ticks (0.033s, all inside 0.12s window)
    sim.step([{ type: 'strike', bellID: 0 }]);
    sim.step();
    sim.step([{ type: 'strike', bellID: 0 }]);
    sim.step();
    sim.step([{ type: 'strike', bellID: 0 }]);

    let hit101: { k: number; strain: number } | null = null;
    for (let t = 0; t < 100; t++) {
      const events = sim.step();
      for (const ev of events) {
        if (ev.type === 'crystalHit' && ev.crystalID === 101 && !hit101) {
          hit101 = { k: ev.k, strain: ev.strain };
        }
      }
    }

    expect(hit101).not.toBeNull();
    expect(hit101?.k).toBe(3);
    // Single strike amp at Socket 101 (dist 225.67, age ~0.76s): 10 * exp(-0.6 * 0.76) ≈ 6.34
    // 3 waves summed ≈ 19.0, times k^(2-1) = 3 => ~57.0
    expect(hit101!.strain).toBeGreaterThan(50);
    expect(hit101!.strain).toBeLessThan(65);
  });

  it('emits Sympathy waves on fracture with generation+1 and enforces G_max cutoff', () => {
    const state = createInitialGameState(content, 303n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.polishing_rig');
    state.upgradeLevels['bell.heavier_clapper'] = 10;
    state.upgradeLevels['bell.sympathetic_stone'] = 5; // sigma = 0.40

    const sim = new Simulation(content, state);
    sim.step([{ type: 'strike', bellID: 0 }]);

    let sawCrystalWave = false;
    let maxGenSeen = 0;
    for (let t = 0; t < 240; t++) {
      const events = sim.step();
      for (const ev of events) {
        if (ev.type === 'waveSpawned' && ev.wave.sourceKind === 'crystal') {
          sawCrystalWave = true;
          maxGenSeen = Math.max(maxGenSeen, ev.wave.generation);
        }
      }
    }

    expect(sawCrystalWave).toBe(true);
    expect(maxGenSeen).toBeGreaterThanOrEqual(1);
    expect(maxGenSeen).toBeLessThanOrEqual(content.constants.waves.maxGeneration);
  });

  it('Floor Tremor sweeps settled floor piles outward into chutes', () => {
    const state = createInitialGameState(content, 404n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.mite_burrow');
    state.upgradeLevels['bell.floor_tremor'] = 5;
    state.upgradeLevels['bell.heavier_clapper'] = 4;

    // Place a floor pile near the right chute (x = 340) with NO mites
    const binIdx = Math.floor(340 / state.floorHeightmap.binWidth);
    state.floorHeightmap.bins[binIdx].values.quartz = 10;

    const sim = new Simulation(content, state);
    let banked = 0;
    for (let strike = 0; strike < 20; strike++) {
      for (let t = 0; t < 20; t++) {
        const events = sim.step(t === 0 ? [{ type: 'strike', bellID: 0 }] : []);
        for (const ev of events) {
          if (ev.type === 'shardsBanked') banked += ev.amount;
        }
      }
    }

    expect(banked).toBeGreaterThan(0);
  });

  it('cracks Seal 1 through 5 stages, drops 80 Q per stage, unlocks Polishing Rig & Seal 1 Broken, and never regrows', () => {
    const state = createInitialGameState(content, 505n);
    state.unlockedDiscoveries.push('discovery.first_strike');
    state.upgradeLevels['bell.heavier_clapper'] = 20; // high amplitude to crack Seal 1 quickly
    state.upgradeLevels['bell.bronze_lip'] = 10;

    const sim = new Simulation(content, state);
    const stagesSeen: number[] = [];
    const discoveriesSeen: string[] = [];

    for (let strike = 0; strike < 25; strike++) {
      for (let t = 0; t < 25; t++) {
        const events = sim.step(t === 0 ? [{ type: 'strike', bellID: 0 }] : []);
        for (const ev of events) {
          if (ev.type === 'sealStage' && ev.chamber === 1) stagesSeen.push(ev.stage);
          if (ev.type === 'discovery') discoveriesSeen.push(ev.id);
        }
      }
    }

    // Run 600 more ticks (10 s) to confirm Seal 1 does not regrow
    for (let t = 0; t < 600; t++) {
      sim.step();
    }

    expect(stagesSeen).toEqual([1, 2, 3, 4, 5]);
    expect(discoveriesSeen).toContain('discovery.polishing_rig');
    expect(discoveriesSeen).toContain('discovery.seal1_broken');
    expect(sim.snapshot.unlockedChambers).toBe(2);

    const seal1 = sim.snapshot.crystals.find((c) => c.socketID === SEAL_1_SOCKET_ID);
    expect(seal1?.isAlive).toBe(false);
    expect(seal1?.hp).toBe(0);
  });

  it('Striker Steady Hand widens window, Tireless boosts tempo after 60 s idle, and beat cannot double-True-Strike', () => {
    const state = createInitialGameState(content, 606n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.striker_arm');
    state.upgradeLevels['striker.build'] = 1;
    state.upgradeLevels['striker.steady_hand'] = 2; // 80 + 30 = 110 ms
    state.upgradeLevels['striker.tireless'] = 1;

    const sim = new Simulation(content, state);
    expect(sim.stats.value('striker.true_strike_window')).toBeCloseTo(0.11, 6);

    // Wait for first beat (~120 ticks = 2.0s)
    for (let t = 0; t < 121; t++) {
      sim.step();
    }
    // Two rapid strikes right after the beat should only produce ONE trueStrike
    const ev1 = sim.step([{ type: 'strike', bellID: 0 }]);
    const ev2 = sim.step([{ type: 'strike', bellID: 0 }]);
    expect(ev1.some((e) => e.type === 'trueStrike')).toBe(true);
    expect(ev2.some((e) => e.type === 'trueStrike')).toBe(false);

    // Run idle for 65 seconds (3900 ticks) and measure beats in the final 10 seconds
    for (let t = 0; t < 3900; t++) {
      sim.step();
    }
    let beatsIn10s = 0;
    for (let t = 0; t < 600; t++) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'beat')) beatsIn10s += 1;
    }
    // Base interval 2.0s -> 5 beats in 10s; Tireless (+30% tempo -> 1.538s) -> 6-7 beats in 10s
    expect(beatsIn10s).toBeGreaterThanOrEqual(6);
  });

  it('migrates a v1 M1 save fixture cleanly to v2 and seeds Seal 1', () => {
    const v1State = createInitialGameState(content, 707n);
    v1State.currencies.quartz = 250;
    v1State.unlockedDiscoveries.push('discovery.first_strike', 'discovery.mite_burrow');
    // Simulate a legacy v1 save without sealStages or Seal 1 crystal
    const legacyRaw = JSON.parse(JSON.stringify(v1State)) as Record<string, unknown>;
    legacyRaw.schemaVersion = 1;
    delete legacyRaw.sealStages;
    legacyRaw.crystals = v1State.crystals.filter((c) => c.socketID !== SEAL_1_SOCKET_ID);

    const migrated = migrateGameState(legacyRaw as Partial<GameState>);
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated?.sealStages).toEqual({});

    const sim = new Simulation(content, migrated!);
    expect(sim.snapshot.currencies.quartz).toBe(250);
    expect(sim.snapshot.crystals.some((c) => c.socketID === SEAL_1_SOCKET_ID)).toBe(true);

    // Base64 round-trip preserves v2 state
    const code = SaveManager.exportBase64(sim.snapshot);
    const reimported = SaveManager.importBase64(code);
    expect(reimported?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(reimported?.currencies.quartz).toBe(250);
  });

  it('is deterministic over 100,000 ticks with M2 Echo, Sympathy, Tremor, and Seal 1 active', () => {
    function run100k(): string {
      const state = createInitialGameState(content, 0x2026a2n);
      state.unlockedDiscoveries.push(
        'discovery.first_strike',
        'discovery.mite_burrow',
        'discovery.striker_arm',
        'discovery.polishing_rig'
      );
      state.upgradeLevels['bell.heavier_clapper'] = 4;
      state.upgradeLevels['bell.floor_tremor'] = 2;
      state.upgradeLevels['bell.sympathetic_stone'] = 2;
      state.upgradeLevels['polish.walls'] = 2;
      state.upgradeLevels['mite.hatch'] = 4;
      state.upgradeLevels['striker.build'] = 1;
      state.upgradeLevels['striker.tempo'] = 2;

      const sim = new Simulation(content, state);
      for (let t = 0; t < 100_000; t++) {
        sim.step(t % 600 === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      }
      return sim.deterministicHash();
    }

    expect(run100k()).toBe(run100k());
  }, 60_000);
});
