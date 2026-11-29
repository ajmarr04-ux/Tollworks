import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import {
  applyCrystalStrain,
  LID_SOCKET_BASE,
  lidBandSocketID,
  sealSocketID
} from '../src/core/crystalSystem';
import { applyOfflineProgress } from '../src/core/offlineSystem';
import { computePendingTimbre, computeRunQEquivalent } from '../src/core/recastSystem';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { StatSheet } from '../src/core/statSheet';
import type { GameEvent, PlayerCommand } from '../src/core/types';
import { CURRENT_SCHEMA_VERSION, PITCH_ORDER } from '../src/core/types';
import { WaveSystem } from '../src/core/waveSystem';
import { migrateGameState } from '../src/persistence/SaveManager';

const content = loadContentDB();

describe('Tollworks WebCore M5 — The Lid, Ending, Font/Recast, Timbre Perks & Offline Progress', () => {
  it('seeds 5 pitch-exclusive Lid bands in Chamber 6 and enforces k >= 4 and Sky R=0.5', () => {
    const state = createInitialGameState(content, 501n);
    state.unlockedChambers = 6;
    const sim = new Simulation(content, state);

    const bands = sim.snapshot.crystals.filter((c) => c.kind === 'lid');
    expect(bands.length).toBe(5);
    expect(bands.map((b) => b.pitch)).toEqual([...PITCH_ORDER]);
    expect(bands.map((b) => b.socketID)).toEqual([
      LID_SOCKET_BASE + 1,
      LID_SOCKET_BASE + 2,
      LID_SOCKET_BASE + 3,
      LID_SOCKET_BASE + 4,
      LID_SOCKET_BASE + 5
    ]);
    for (const b of bands) {
      expect(b.maxHP).toBe(300_000);
      expect(b.position.y).toBe(6 * 700 - 35);
    }

    // Strict pitch resonance on Lid: own pitch = 1.0, other base pitch = 0.0, Sky = 0.5
    expect(WaveSystem.resonance('quartz', 'quartz', sim.stats, content, 'lid')).toBe(1.0);
    expect(WaveSystem.resonance('amber', 'quartz', sim.stats, content, 'lid')).toBe(0.0);
    expect(WaveSystem.resonance('violet', 'cobalt', sim.stats, content, 'lid')).toBe(0.0);
    expect(WaveSystem.resonance('sky', 'quartz', sim.stats, content, 'lid')).toBe(0.5);
    expect(WaveSystem.resonance('sky', 'violet', sim.stats, content, 'lid')).toBe(0.5);

    // k < 4 is blocked on Lid bands
    const events: GameEvent[] = [];
    applyCrystalStrain(
      { crystalID: lidBandSocketID(0), k: 3, strain: 1e12, maxGeneration: 0 },
      sim.snapshot,
      sim.stats,
      content,
      events
    );
    expect(events.some((e) => e.type === 'sealBlocked' && e.requiredK === 4)).toBe(true);
    expect(bands[0].hp).toBe(300_000);
  });

  it('regrows damaged/broken Lid bands at 10%/s outside Crescendo and triggers Ending when all 5 break in one Crescendo', () => {
    const state = createInitialGameState(content, 502n);
    state.unlockedChambers = 6;
    state.crescendoRemaining = 0;
    const sim = new Simulation(content, state);

    // Break band 0 outside Crescendo
    const events: GameEvent[] = [];
    applyCrystalStrain(
      { crystalID: lidBandSocketID(0), k: 4, strain: 400_000, maxGeneration: 0 },
      sim.snapshot,
      sim.stats,
      content,
      events
    );
    const band0 = sim.snapshot.crystals.find((c) => c.socketID === lidBandSocketID(0))!;
    expect(band0.isAlive).toBe(false);
    expect(band0.hp).toBe(0);

    // Step 2 seconds (120 ticks) outside Crescendo -> regrows 20% of maxHP and revives
    for (let i = 0; i < 120; i++) {
      sim.step();
    }
    expect(band0.isAlive).toBe(true);
    expect(band0.hp).toBeCloseTo(band0.maxHP * 0.2, -2);

    // Now enter Crescendo and break all 5 bands
    sim.snapshot.crescendoRemaining = 10.0;
    const breakEvents: GameEvent[] = [];
    for (let i = 0; i < 5; i++) {
      applyCrystalStrain(
        { crystalID: lidBandSocketID(i), k: 4, strain: 400_000, maxGeneration: 0 },
        sim.snapshot,
        sim.stats,
        content,
        breakEvents
      );
    }

    expect(sim.snapshot.lidBroken).toBe(true);
    expect(sim.snapshot.unlockedDiscoveries).toContain('discovery.lid_broken');
    expect(sim.snapshot.stats.totalLidBreaks).toBe(1);
    expect(sim.snapshot.stats.fastestLidBreakSec).not.toBeNull();
    expect(breakEvents.some((e) => e.type === 'lidBroken')).toBe(true);

    // Once broken, bands do NOT regrow even after Crescendo ends
    sim.snapshot.crescendoRemaining = 0;
    for (let i = 0; i < 120; i++) {
      sim.step();
    }
    expect(band0.isAlive).toBe(false);
    expect(band0.hp).toBe(0);
  });

  it('computes Timbre correctly, executes Recast end-to-end, scales Seal/Lid HP by 8x, and preserves perks/Loom/Pylon layouts', () => {
    const state = createInitialGameState(content, 503n);
    state.unlockedChambers = 6;
    state.lidBroken = true;
    state.unlockedDiscoveries.push('discovery.lid_broken', 'discovery.seal2_broken', 'discovery.seal4_broken');
    // 1e6*1 + 1e5*10 + 1e4*100 + 1e3*1000 + 1e2*10000 = 5e6 -> floor(sqrt(5)) = 2 Timbre
    state.runLifetimeCurrencies.quartz = 1_000_000;
    state.runLifetimeCurrencies.amber = 100_000;
    state.runLifetimeCurrencies.cobalt = 10_000;
    state.runLifetimeCurrencies.verdigris = 1_000;
    state.runLifetimeCurrencies.violet = 100;
    state.currencies.quartz = 99999;
    state.upgradeLevels['bell.heavier_clapper'] = 10;
    state.upgradeLevels['pylon.build'] = 1;
    state.upgradeLevels['forge.peal_loom'] = 1;

    const sim = new Simulation(content, state);
    expect(computeRunQEquivalent(sim.snapshot, content)).toBe(5_000_000);
    expect(computePendingTimbre(sim.snapshot, content)).toBe(2);

    // Customize Loom pattern & Pylon position before Recast
    sim.step([
      { type: 'placePylon', id: 1, at: { x: 150, y: 320 } },
      { type: 'toggleLoomCell', bellID: 0, step: 2 }
    ]);
    const savedCellActive = sim.snapshot.loom.pattern.rows[0][2].active;

    // Give some Timbre & buy head-start perks prior to Recast
    sim.snapshot.currencies.timbre = 20;
    sim.step([
      { type: 'buy', upgradeID: 'timbre.head_start_striker', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.starting_mites', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.heirloom_bell', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.first_echo', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.pylon_blueprint', count: 'one' }
    ]);

    const recastEvents = sim.step([{ type: 'recast', variant: 'inverted_gravity' }]);
    const rcEv = recastEvents.find((e) => e.type === 'recastCompleted');
    expect(rcEv).toBeDefined();
    if (rcEv && rcEv.type === 'recastCompleted') {
      expect(rcEv.recastCount).toBe(1);
      expect(rcEv.timbreEarned).toBe(2);
      expect(rcEv.variant).toBe('inverted_gravity');
    }

    const post = sim.snapshot;
    expect(post.recastCount).toBe(1);
    expect(post.activeVariants).toContain('inverted_gravity');
    expect(post.unlockedChambers).toBe(1);
    expect(post.lidBroken).toBe(false);
    expect(post.upgradeLevels['bell.heavier_clapper']).toBeUndefined();

    // Preserved across Recast
    expect(post.timbrePerks['timbre.head_start_striker']).toBe(1);
    expect(post.timbrePerks['timbre.starting_mites']).toBe(1);
    expect(post.loom.pattern.rows[0][2].active).toBe(savedCellActive);
    expect(post.savedPylonLayout.length).toBe(1);
    expect(post.savedPylonLayout[0].position).toEqual({ x: 150, y: 320 });

    // Head-start perks applied immediately
    expect(sim.stats.isUnlocked('feature.striker')).toBe(true);
    expect(post.mites.length).toBe(5);
    expect(post.secondaryBells.length).toBe(1);
    expect(post.pylons.length).toBe(1);
    expect(post.pylons[0].position).toEqual({ x: 150, y: 320 });
    expect(post.currencies.quartz).toBe(200);

    // Seal 1 HP multiplied by 8^1 = 8x (2000 * 8 = 16000)
    const seal1 = post.crystals.find((c) => c.socketID === sealSocketID(1))!;
    expect(seal1.maxHP).toBe(16_000);
  });

  it('loads all 20 Timbre perks and unlocks Sky pitch retuning and Echoing Sleep 100% offline', () => {
    const fontPerks = content.upgrades.filter((u) => u.structure === 'font');
    expect(fontPerks.length).toBe(20);

    const state = createInitialGameState(content, 504n);
    state.lidBroken = true;
    state.unlockedDiscoveries.push('discovery.lid_broken');
    state.currencies.timbre = 500;
    const sim = new Simulation(content, state);

    // Sky pitch blocked before perk
    sim.step([{ type: 'retune', bellID: 0, pitch: 'sky' }]);
    expect(sim.snapshot.greatBellPitch).toBe('quartz');

    // Buy Sky pitch, Echoing Sleep, Global Harmonic, Shard Abundance, Deep Interference
    sim.step([
      { type: 'buy', upgradeID: 'timbre.sky_pitch', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.echoing_sleep', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.global_harmonic', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.shard_abundance', count: 'one' },
      { type: 'buy', upgradeID: 'timbre.deep_interference', count: 'one' }
    ]);

    expect(sim.stats.isUnlocked('feature.sky_pitch')).toBe(true);
    expect(sim.stats.value('offline.efficiency')).toBe(1.0);
    expect(sim.stats.value('timbre.global_mult')).toBeCloseTo(1.15, 5);
    expect(sim.stats.value('timbre.yield_mult')).toBeCloseTo(1.15, 5);
    expect(sim.stats.value('interference.gamma')).toBeCloseTo(1.35, 5);

    // Now retuning Great Bell to Sky succeeds
    sim.step([{ type: 'retune', bellID: 0, pitch: 'sky' }]);
    expect(sim.snapshot.greatBellPitch).toBe('sky');
  });

  it('enforces all 3 Recast variant rules: inverted_gravity, wandering_moss, and mirrored_walls', () => {
    // 1. inverted_gravity: shards accelerate upward
    const invState = createInitialGameState(content, 505n);
    invState.activeVariants = ['inverted_gravity'];
    invState.upgradeLevels['bell.heavier_clapper'] = 12;
    const invSim = new Simulation(content, invState);
    invSim.step([{ type: 'strike', bellID: 0 }]);
    let sawUpwardShard = false;
    for (let i = 0; i < 120; i++) {
      invSim.step();
      if (invSim.airborneShards.some((s) => s.velocity.y > 150)) {
        sawUpwardShard = true;
        break;
      }
    }
    expect(sawUpwardShard).toBe(true);

    // 2. wandering_moss: seeds moss in Chamber 1 without needing Chamber 4
    const mossState = createInitialGameState(content, 506n);
    mossState.activeVariants = ['wandering_moss'];
    const mossSim = new Simulation(content, mossState);
    mossSim.step();
    expect(mossSim.snapshot.mossSeeded).toBe(true);
    expect(mossSim.snapshot.mossSegments.length).toBeGreaterThan(0);

    // 3. mirrored_walls: grants reflectionOrder >= 1 even without Polish Walls
    const mirState = createInitialGameState(content, 507n);
    mirState.activeVariants = ['mirrored_walls'];
    const mirSim = new Simulation(content, mirState);
    const evs = mirSim.step([{ type: 'strike', bellID: 0 }]);
    const waveEv = evs.find((e) => e.type === 'waveSpawned');
    expect(waveEv).toBeDefined();
    if (waveEv && waveEv.type === 'waveSpawned') {
      expect(waveEv.wave.reflectionOrder).toBeGreaterThanOrEqual(1);
    }
  });

  it('clamps offline progress at 12h, respects 0.5 vs 1.0 efficiency, and never mutates seals/moss/Hum', () => {
    const state = createInitialGameState(content, 508n);
    state.idleRatesByPitch.quartz = 10;
    state.idleRatesByPitch.amber = 2;
    state.humLevel = 0.42;
    state.mossSegments = ['left:54'];
    const seal1Before = state.crystals.find((c) => c.socketID === sealSocketID(1))!.hp;

    // 24 hours away -> clamped to 12 hours (43200s) at 0.5 efficiency
    const baseStats = new StatSheet(content, state.upgradeLevels, state.timbrePerks);
    const report1 = applyOfflineProgress(state, baseStats, content, 86400);
    expect(report1.clampedSeconds).toBe(43200);
    expect(report1.efficiency).toBe(0.5);
    expect(report1.earnings.quartz).toBeCloseTo(10 * 43200 * 0.5, 4);
    expect(report1.earnings.amber).toBeCloseTo(2 * 43200 * 0.5, 4);
    expect(state.humLevel).toBe(0.42);
    expect(state.mossSegments).toEqual(['left:54']);
    expect(state.crystals.find((c) => c.socketID === sealSocketID(1))!.hp).toBe(seal1Before);

    // With Echoing Sleep perk -> 1.0 efficiency
    state.timbrePerks['timbre.echoing_sleep'] = 1;
    const perkStats = new StatSheet(content, state.upgradeLevels, state.timbrePerks);
    const report2 = applyOfflineProgress(state, perkStats, content, 3600);
    expect(report2.clampedSeconds).toBe(3600);
    expect(report2.efficiency).toBe(1.0);
    expect(report2.earnings.quartz).toBeCloseTo(36000, 4);
  });

  it('migrates v4 saves cleanly to v5 and preserves M5 determinism', () => {
    const rawV4 = {
      ...createInitialGameState(content, 509n),
      schemaVersion: 4
    } as Partial<ReturnType<typeof createInitialGameState>>;
    delete rawV4.lidBroken;
    delete rawV4.recastCount;
    delete rawV4.timbrePerks;
    delete rawV4.activeVariants;
    delete rawV4.idleRatesByPitch;
    delete rawV4.stats;

    const migrated = migrateGameState(rawV4);
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated!.lidBroken).toBe(false);
    expect(migrated!.recastCount).toBe(0);
    expect(migrated!.timbrePerks).toEqual({});
    expect(migrated!.activeVariants).toEqual([]);

    // Determinism across two identical M5 runs
    const run = () => {
      const s = createInitialGameState(content, 9001n);
      s.unlockedChambers = 6;
      s.crescendoRemaining = 8;
      s.timbrePerks['timbre.sky_pitch'] = 1;
      const sim = new Simulation(content, s);
      const script: Record<number, PlayerCommand[]> = {
        1: [{ type: 'retune', bellID: 0, pitch: 'sky' }],
        5: [{ type: 'strike', bellID: 0 }],
        65: [{ type: 'strike', bellID: 0 }]
      };
      for (let t = 0; t < 600; t++) {
        sim.step(script[t] ?? []);
      }
      return sim.deterministicHash();
    };
    expect(run()).toBe(run());
  });
});
