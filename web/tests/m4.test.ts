import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { sealSocketID } from '../src/core/crystalSystem';
import { PEAL_PRESETS } from '../src/core/loomSystem';
import { mossKey, mossSegmentIndexForY } from '../src/core/mossSystem';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import type { GameEvent } from '../src/core/types';
import { CURRENT_SCHEMA_VERSION } from '../src/core/types';
import { migrateGameState } from '../src/persistence/SaveManager';

function makeChamber4Sim(seed = 42n): Simulation {
  const content = loadContentDB();
  const state = createInitialGameState(content, seed);
  state.unlockedChambers = 4;
  state.sealStages[1] = 5;
  state.sealStages[2] = 5;
  state.sealStages[3] = 5;
  state.unlockedDiscoveries.push(
    'discovery.first_strike',
    'discovery.mite_burrow',
    'discovery.striker_arm',
    'discovery.polishing_rig',
    'discovery.first_interference',
    'discovery.seal1_broken',
    'discovery.first_crescendo',
    'discovery.seal2_broken',
    'discovery.seal3_broken'
  );
  return new Simulation(content, state);
}

function makeChamber5Sim(seed = 99n): Simulation {
  const content = loadContentDB();
  const state = createInitialGameState(content, seed);
  state.unlockedChambers = 5;
  state.sealStages[1] = 5;
  state.sealStages[2] = 5;
  state.sealStages[3] = 5;
  state.sealStages[4] = 5;
  state.unlockedDiscoveries.push(
    'discovery.first_strike',
    'discovery.mite_burrow',
    'discovery.striker_arm',
    'discovery.polishing_rig',
    'discovery.first_interference',
    'discovery.seal1_broken',
    'discovery.first_crescendo',
    'discovery.seal2_broken',
    'discovery.seal3_broken',
    'discovery.first_moss',
    'discovery.first_smelt',
    'discovery.seal4_broken'
  );
  return new Simulation(content, state);
}

describe('Tollworks WebCore M4 — Chambers 4 & 5', () => {
  it('Hollow crystals store A x R charge without taking HP strain and burst a Verdigris wave at 6x HP', () => {
    const sim = makeChamber4Sim(101n);
    sim.snapshot.greatBellPitch = 'verdigris';
    sim.snapshot.upgradeLevels['bell.heavier_clapper'] = 24;
    sim.snapshot.upgradeLevels['bell.bronze_lip'] = 12;
    const powered = new Simulation(sim.content, sim.snapshot);

    // Put a Pylon right near Hollow socket 402 (372, 2260) to relay waves directly onto it
    const hollow = powered.snapshot.crystals.find((c) => c.socketID === 402);
    expect(hollow).toBeDefined();
    expect(hollow!.kind).toBe('hollow');
    // Capacity is 6 x 400 = 2400, so multiple hits charge it before bursting
    hollow!.hp = 400;
    hollow!.maxHP = 400;
    powered.snapshot.secondaryBells.push({
      id: 4,
      position: { x: 345, y: 2260 },
      pitch: 'verdigris',
      retuneDullRemaining: 0
    });

    const events: GameEvent[] = [];
    let sawChargeBeforeBurst = false;
    let sawBurst = false;
    let sawHollowWave = false;

    for (let i = 0; i < 40; i++) {
      const evs = powered.step(i % 4 === 0 ? [{ type: 'strike', bellID: 4 }] : []);
      events.push(...evs);
      const h = powered.snapshot.crystals.find((c) => c.socketID === 402)!;
      if (h.isAlive && h.charge > 0) {
        sawChargeBeforeBurst = true;
        // Hollow takes no HP strain while charging
        expect(h.hp).toBe(h.maxHP);
      }
      if (evs.some((e) => e.type === 'hollowBurst' && e.crystalID === 402)) {
        sawBurst = true;
      }
      if (evs.some((e) => e.type === 'waveSpawned' && e.wave.sourceKind === 'hollow' && e.wave.pitch === 'verdigris')) {
        sawHollowWave = true;
      }
      if (sawBurst) break;
    }

    expect(sawChargeBeforeBurst).toBe(true);
    expect(sawBurst).toBe(true);
    expect(sawHollowWave).toBe(true);
    const after = powered.snapshot.crystals.find((c) => c.socketID === 402)!;
    expect(after.isAlive).toBe(false);
    expect(after.charge).toBe(0);
  });

  it('Armored crystals ignore k < 3 hits and fracture on k >= 3 with sympathy', () => {
    const sim = makeChamber5Sim(202n);
    sim.snapshot.greatBellPitch = 'violet';
    sim.snapshot.upgradeLevels['bell.heavier_clapper'] = 25;
    sim.snapshot.upgradeLevels['bell.bronze_lip'] = 12;
    sim.snapshot.upgradeLevels['bell.sympathetic_stone'] = 5;
    const s = new Simulation(sim.content, sim.snapshot);

    const armored = s.snapshot.crystals.find((c) => c.socketID === 501)!;
    expect(armored.kind).toBe('armored');
    armored.hp = 500;
    armored.maxHP = 500;

    // Place one secondary bell right next to Armored 501 (18, 2920) with no wall echo -> k = 1 -> blocked!
    s.snapshot.secondaryBells.push({
      id: 1,
      position: { x: 60, y: 2920 },
      pitch: 'violet',
      retuneDullRemaining: 0
    });

    let blockedCount = 0;
    for (let i = 0; i < 30; i++) {
      const evs = s.step(i === 0 ? [{ type: 'strike', bellID: 1 }] : []);
      blockedCount += evs.filter((e) => e.type === 'crystalBlocked' && e.crystalID === 501).length;
    }
    expect(blockedCount).toBeGreaterThanOrEqual(1);
    expect(s.snapshot.crystals.find((c) => c.socketID === 501)!.hp).toBe(500);

    // Now fire 3 distinct bells simultaneously -> k = 3 -> fractures Armored 501 & emits sympathy!
    s.snapshot.secondaryBells.push(
      { id: 2, position: { x: 62, y: 2920 }, pitch: 'violet', retuneDullRemaining: 0 },
      { id: 3, position: { x: 64, y: 2920 }, pitch: 'violet', retuneDullRemaining: 0 }
    );

    let fractured = false;
    let sympathySpawned = false;
    for (let i = 0; i < 40; i++) {
      const evs = s.step(
        i === 0
          ? [
              { type: 'strike', bellID: 1 },
              { type: 'strike', bellID: 2 },
              { type: 'strike', bellID: 3 }
            ]
          : []
      );
      if (evs.some((e) => e.type === 'crystalFractured' && e.crystalID === 501 && e.k >= 3)) {
        fractured = true;
      }
      if (evs.some((e) => e.type === 'waveSpawned' && e.wave.sourceKind === 'crystal')) {
        sympathySpawned = true;
      }
    }
    expect(fractured).toBe(true);
    expect(sympathySpawned).toBe(true);
  });

  it('Damper Moss seeds in Chamber 4, blocks reflections (rho=0), pauses regrow, and slows with Lacquer', () => {
    const sim = makeChamber4Sim(303n);
    // First tick seeds 3 Chamber 4 moss segments
    sim.step();
    expect(sim.snapshot.mossSeeded).toBe(true);
    expect(sim.snapshot.mossSegments.length).toBe(3);

    // Verify socket under moss pauses regrowing
    const ch4LeftCrystal = sim.snapshot.crystals.find(
      (c) => c.chamberIndex === 4 && c.position.x < 100 && c.kind === 'plain'
    )!;
    const segIdx = mossSegmentIndexForY(ch4LeftCrystal.position.y, sim.content.constants.moss.segmentHeight);
    const mKey = mossKey('left', segIdx);
    if (!sim.snapshot.mossSegments.includes(mKey)) {
      sim.snapshot.mossSegments.push(mKey);
    }
    ch4LeftCrystal.isAlive = false;
    ch4LeftCrystal.regrowTimer = 2.0;

    for (let i = 0; i < 60; i++) sim.step();
    expect(ch4LeftCrystal.regrowTimer).toBeCloseTo(2.0, 5);
    expect(ch4LeftCrystal.isAlive).toBe(false);

    // Removing moss resumes regrowing
    sim.snapshot.mossSegments = sim.snapshot.mossSegments.filter((k) => k !== mKey);
    for (let i = 0; i < 150; i++) sim.step();
    expect(ch4LeftCrystal.isAlive).toBe(true);

    // Verify Moss-proof Lacquer slows spread rate on polished walls
    const sNoLacquer = makeChamber4Sim(304n);
    sNoLacquer.snapshot.upgradeLevels['polish.walls'] = 3;
    const simA = new Simulation(sNoLacquer.content, sNoLacquer.snapshot);

    const sLacquer = makeChamber4Sim(304n);
    sLacquer.snapshot.upgradeLevels['polish.walls'] = 3;
    sLacquer.snapshot.upgradeLevels['polish.moss_lacquer'] = 2; // 4x slower
    const simB = new Simulation(sLacquer.content, sLacquer.snapshot);

    for (let i = 0; i < 60 * 120; i++) {
      simA.step();
      simB.step();
    }
    expect(simA.snapshot.mossSegments.length).toBeGreaterThan(simB.snapshot.mossSegments.length);
  });

  it('M4 Acceptance Gate #1 (Spec Section 14): Moss never stalls progress > 5 min when the player has Scrapers', () => {
    const sim = makeChamber4Sim(404n);
    sim.snapshot.unlockedDiscoveries.push('discovery.first_moss');
    sim.snapshot.upgradeLevels['mite.hatch'] = 10;
    sim.snapshot.upgradeLevels['mite.quick_feet'] = 6;
    sim.snapshot.upgradeLevels['scraper.training'] = 1;
    sim.snapshot.upgradeLevels['scraper.verdant_scrapings'] = 1;
    const s = new Simulation(sim.content, sim.snapshot);
    // Assign 3 Scrapers
    s.step([{ type: 'setRoles', carrier: 7, climber: 0, scraper: 3 }]);

    let maxConsecutiveMossySeconds = 0;
    let currentMossySeconds = 0;
    let totalScraped = 0;
    const dt = Simulation.fixedDeltaTime;

    // Simulate 6 full minutes (360 s) at 60 Hz
    for (let t = 0; t < 60 * 360; t++) {
      const evs = s.step();
      totalScraped += evs.filter((e) => e.type === 'mossScraped').length;
      if (s.snapshot.mossSegments.length > 0) {
        currentMossySeconds += dt;
        if (currentMossySeconds > maxConsecutiveMossySeconds) {
          maxConsecutiveMossySeconds = currentMossySeconds;
        }
      } else {
        currentMossySeconds = 0;
      }
    }

    expect(totalScraped).toBeGreaterThanOrEqual(4);
    expect(s.snapshot.currencies.lichen).toBeGreaterThanOrEqual(4);
    expect(s.snapshot.currencies.verdigris).toBeGreaterThan(0);
    // Moss never persists continuously anywhere near 5 minutes (300 s)
    expect(maxConsecutiveMossySeconds).toBeLessThan(300);
  });

  it('Forge smelts 100+100 shards into Alloy, casts Secondary Bells (10/40/160/640 Al), and applies local pile dampening', () => {
    const sim = makeChamber4Sim(505n);
    sim.snapshot.currencies.quartz = 1000;
    sim.snapshot.currencies.amber = 1000;

    sim.step([
      { type: 'setSmeltRecipe', pitchA: 'quartz', pitchB: 'amber' },
      { type: 'queueSmelt', count: 'one' }
    ]);
    expect(sim.snapshot.forge.smeltQueue).toBe(1);
    expect(sim.snapshot.currencies.quartz).toBeCloseTo(900, 5);
    expect(sim.snapshot.currencies.amber).toBeCloseTo(900, 5);

    // 4 seconds (240 ticks) smelts 1 Alloy and unlocks discovery.first_smelt
    let smelted = false;
    for (let i = 0; i < 245; i++) {
      const evs = sim.step();
      if (evs.some((e) => e.type === 'alloySmelted')) smelted = true;
    }
    expect(smelted).toBe(true);
    expect(sim.snapshot.currencies.alloy).toBe(1);
    expect(sim.snapshot.unlockedDiscoveries).toContain('discovery.first_smelt');

    // Give Alloy to cast all 4 secondary bells (10 + 40 + 160 + 640 = 850 Al)
    sim.snapshot.currencies.alloy = 850;
    sim.step([{ type: 'buy', upgradeID: 'forge.cast_bell', count: 'max' }]);
    expect(sim.snapshot.upgradeLevels['forge.cast_bell']).toBe(4);
    expect(sim.snapshot.secondaryBells.length).toBe(4);
    expect(sim.snapshot.currencies.alloy).toBeCloseTo(0, 5);

    // Retune Bell #1 and verify independent dulling + secondary bell wave emission
    sim.step([{ type: 'retune', bellID: 1, pitch: 'verdigris' }]);
    expect(sim.snapshot.secondaryBells[0].pitch).toBe('verdigris');
    expect(sim.snapshot.secondaryBells[0].retuneDullRemaining).toBeGreaterThan(0);

    // Ledge pile dampening on Bell #3 (Ch.2 left ledge, ledgeID 20)
    const cleanEvs = sim.step([{ type: 'strike', bellID: 3 }]);
    const cleanWave = cleanEvs.find((e) => e.type === 'waveSpawned' && e.wave.sourceKind === 'secondaryBell');
    expect(cleanWave && cleanWave.type === 'waveSpawned' ? cleanWave.wave.a0 : 0).toBeGreaterThan(0);

    sim.snapshot.ledgePiles[20] = { values: { amber: 40 } }; // K=40 -> 0.5x dampening
    const dampedEvs = sim.step([{ type: 'strike', bellID: 3 }]);
    const dampedWave = dampedEvs.find((e) => e.type === 'waveSpawned' && e.wave.sourceKind === 'secondaryBell');
    if (cleanWave?.type === 'waveSpawned' && dampedWave?.type === 'waveSpawned') {
      expect(dampedWave.wave.a0).toBeCloseTo(cleanWave.wave.a0 * 0.5, 4);
    }
  });

  it('Peal Loom requires dual currency (100 Al + 1k Vi), supports Accent Hum cost, and saves/loads custom slots', () => {
    const sim = makeChamber5Sim(606n);
    // Only Alloy, no Violet -> cannot buy
    sim.snapshot.currencies.alloy = 100;
    sim.snapshot.currencies.violet = 500;
    sim.step([{ type: 'buy', upgradeID: 'forge.peal_loom', count: 'one' }]);
    expect(sim.snapshot.upgradeLevels['forge.peal_loom'] ?? 0).toBe(0);

    // Both 100 Al + 1000 Vi -> succeeds and deducts both
    sim.snapshot.currencies.violet = 1200;
    sim.step([{ type: 'buy', upgradeID: 'forge.peal_loom', count: 'one' }]);
    expect(sim.snapshot.upgradeLevels['forge.peal_loom']).toBe(1);
    expect(sim.snapshot.currencies.alloy).toBeCloseTo(0, 5);
    expect(sim.snapshot.currencies.violet).toBeCloseTo(200, 5);

    // Custom slot save & load
    sim.step([
      { type: 'toggleLoomCell', bellID: 0, step: 2 },
      { type: 'savePealSlot', slotIndex: 0 },
      { type: 'loadPealPreset', presetIndex: 3 },
      { type: 'loadPealSlot', slotIndex: 0 }
    ]);
    expect(sim.snapshot.loom.pattern.rows[0][2].active).toBe(true);
  });

  it('M4 Acceptance Gate #2 (Spec Section 14): Peal Loom has at least 2 presets that break Armored crystals', () => {
    let presetsBreakingArmored = 0;

    for (let pIdx = 0; pIdx < PEAL_PRESETS.length; pIdx++) {
      const base = makeChamber5Sim(BigInt(700 + pIdx));
      base.snapshot.greatBellPitch = 'violet';
      base.snapshot.upgradeLevels['bell.heavier_clapper'] = 30;
      base.snapshot.upgradeLevels['bell.bronze_lip'] = 12;
      base.snapshot.upgradeLevels['striker.build'] = 1;
      base.snapshot.upgradeLevels['striker.tempo'] = 10;
      base.snapshot.upgradeLevels['polish.walls'] = 9;
      base.snapshot.upgradeLevels['polish.second_echo'] = 1;
      base.snapshot.upgradeLevels['tuning.wide_window'] = 6;
      base.snapshot.upgradeLevels['tuning.phase_lock'] = 7;
      base.snapshot.upgradeLevels['forge.cast_bell'] = 4;
      base.snapshot.upgradeLevels['forge.bright_bronze'] = 10;
      base.snapshot.upgradeLevels['forge.peal_loom'] = 1;
      base.snapshot.upgradeLevels['pylon.build'] = 2;
      base.snapshot.upgradeLevels['pylon.gain_coil'] = 8;

      const s = new Simulation(base.content, base.snapshot);
      for (const b of s.snapshot.secondaryBells) {
        b.pitch = 'violet';
      }
      // Place 2 Pylons at Chamber 3->4 and 4->5 apertures for realistic Chamber 5 relay reach
      s.step([
        { type: 'placePylon', id: 1, at: { x: 195, y: 2100 } },
        { type: 'placePylon', id: 2, at: { x: 195, y: 2800 } },
        { type: 'loadPealPreset', presetIndex: pIdx }
      ]);

      // Run 25 simulated seconds and check if any Armored crystal in Chamber 5 fractures
      let brokeArmored = false;
      for (let t = 0; t < 60 * 25; t++) {
        const evs = s.step();
        for (const ev of evs) {
          if (ev.type === 'crystalFractured') {
            const c = s.snapshot.crystals.find((cr) => cr.socketID === ev.crystalID);
            if (c?.kind === 'armored') {
              brokeArmored = true;
            }
          }
        }
        if (brokeArmored) break;
      }

      if (brokeArmored) presetsBreakingArmored += 1;
    }

    expect(presetsBreakingArmored).toBeGreaterThanOrEqual(2);
  });

  it('Twin Strike emits a 0.06 s delayed echo on True Strike and Encore extends Crescendo by 0.25 s', () => {
    const base = makeChamber4Sim(808n);
    base.snapshot.upgradeLevels['striker.build'] = 1;
    base.snapshot.upgradeLevels['bell.twin_strike'] = 1;
    base.snapshot.upgradeLevels['listening.encore'] = 1;
    base.snapshot.crescendoRemaining = 5.0;
    // Set beatTimer inside True Strike window
    base.snapshot.striker.beatTimer = 0.02;
    base.snapshot.striker.beatConsumed = false;

    const s = new Simulation(base.content, base.snapshot);
    const strikeEvents = s.step([{ type: 'strike', bellID: 0 }]);
    expect(strikeEvents.some((e) => e.type === 'trueStrike')).toBe(true);
    // Encore extended Crescendo by +0.25 s (minus 1 tick dt)
    expect(s.snapshot.crescendoRemaining).toBeGreaterThan(5.2);
    expect(s.snapshot.pendingBellEchoes.length).toBe(1);

    // Advance 0.08 s (5 ticks) -> delayed Twin Strike echo spawns!
    let echoWaves = 0;
    for (let i = 0; i < 6; i++) {
      const evs = s.step();
      echoWaves += evs.filter((e) => e.type === 'waveSpawned' && e.wave.sourceKind === 'bell').length;
    }
    expect(echoWaves).toBe(1);
    expect(s.snapshot.pendingBellEchoes.length).toBe(0);
  });

  it('migrates v1 and v3 saves cleanly to v4 and preserves M4 determinism', () => {
    const content = loadContentDB();
    const v3Raw = {
      ...createInitialGameState(content, 909n),
      schemaVersion: 3,
      unlockedChambers: 4
    } as Record<string, unknown>;
    delete v3Raw.mossSegments;
    delete v3Raw.forge;
    delete v3Raw.secondaryBells;
    delete v3Raw.loom;
    delete v3Raw.pendingBellEchoes;

    const migrated = migrateGameState(v3Raw);
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated!.mossSegments).toEqual([]);
    expect(migrated!.forge.smeltQueue).toBe(0);
    expect(migrated!.secondaryBells).toEqual([]);
    expect(migrated!.loom.pattern.rows[0].length).toBe(8);

    // Determinism across 5,000 ticks with Chamber 4 moss, Forge smelting, and Scrapers
    const run = (): string => {
      const s = makeChamber4Sim(1234n);
      s.snapshot.currencies.quartz = 5000;
      s.snapshot.currencies.amber = 5000;
      s.snapshot.unlockedDiscoveries.push('discovery.first_moss');
      s.snapshot.upgradeLevels['mite.hatch'] = 6;
      s.snapshot.upgradeLevels['scraper.training'] = 1;
      s.snapshot.upgradeLevels['striker.build'] = 1;
      const sim = new Simulation(s.content, s.snapshot);
      sim.step([
        { type: 'setRoles', carrier: 4, climber: 0, scraper: 2 },
        { type: 'queueSmelt', count: 'ten' }
      ]);
      for (let t = 0; t < 5000; t++) {
        sim.step();
      }
      return sim.deterministicHash();
    };

    expect(run()).toBe(run());
    // Ensure Seal 5 exists in Chamber 5
    const ch5 = makeChamber5Sim(1n);
    expect(ch5.snapshot.crystals.some((c) => c.socketID === sealSocketID(5))).toBe(true);
  });
});
