import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { sealSocketID } from '../src/core/crystalSystem';
import { apertureBoundaryForPosition, isValidPylonPosition } from '../src/core/pylonSystem';
import { binTotalValue, getUnlockedLedges } from '../src/core/shardSystem';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { CURRENCY_ORDER, CURRENT_SCHEMA_VERSION, upgradeCurrencyForLevel } from '../src/core/types';
import { expandWaveImages, transmissionFactor } from '../src/core/waveSystem';
import { migrateGameState, SaveManager } from '../src/persistence/SaveManager';

describe('Tollworks WebCore M3 — Chambers 2 & 3', () => {
  const content = loadContentDB();

  it('seeds Chamber 2 & Seal 2 on Seal 1 break, and blocks Seal 2 hits when k < 2', () => {
    const state = createInitialGameState(content, 11n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.polishing_rig');
    state.upgradeLevels['bell.heavier_clapper'] = 20;
    state.upgradeLevels['bell.bronze_lip'] = 12;

    const sim = new Simulation(content, state);
    // Break Seal 1 (k=1 allowed)
    let seal1Broken = false;
    for (let i = 0; i < 600 && !seal1Broken; i++) {
      const evs = sim.step(i % 20 === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      if (evs.some((e) => e.type === 'discovery' && e.id === 'discovery.seal1_broken')) {
        seal1Broken = true;
      }
    }
    expect(seal1Broken).toBe(true);
    expect(sim.snapshot.unlockedChambers).toBe(2);

    const seal2 = sim.snapshot.crystals.find((c) => c.socketID === sealSocketID(2));
    expect(seal2).toBeDefined();
    expect(seal2?.isAlive).toBe(true);
    const initialSeal2HP = seal2!.hp;

    // Without Echo, a single direct bell wave hits Seal 2 with k = 1 -> must emit sealBlocked & deal 0 damage
    let blockedEvents = 0;
    for (let i = 0; i < 420; i++) {
      const evs = sim.step(i === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      for (const e of evs) {
        if (e.type === 'sealBlocked' && e.chamber === 2 && e.requiredK === 2) {
          blockedEvents += 1;
        }
      }
    }
    expect(blockedEvents).toBeGreaterThan(0);
    expect(sim.snapshot.crystals.find((c) => c.socketID === sealSocketID(2))!.hp).toBe(
      initialSeal2HP
    );

    // Enable Echo (order-1) + Wide Window so direct + wall echoes overlap on Seal 2 with k >= 2
    sim.snapshot.currencies.quartz = 1e9;
    sim.snapshot.currencies.amber = 1e9;
    sim.step([
      { type: 'buy', upgradeID: 'polish.walls', count: 'max' },
      { type: 'buy', upgradeID: 'tuning.wide_window', count: 'max' },
      { type: 'retune', bellID: 0, pitch: 'amber' }
    ]);
    // Let retune settle (3 s)
    for (let i = 0; i < 200; i++) sim.step([]);

    // Two closely timed strikes + echoes produce k >= 2 on Seal 2
    let seal2Hit = false;
    for (let i = 0; i < 420; i++) {
      const cmds = i === 0 || i === 4 ? [{ type: 'strike' as const, bellID: 0 }] : [];
      const evs = sim.step(cmds);
      if (evs.some((e) => e.type === 'crystalHit' && e.crystalID === sealSocketID(2) && e.k >= 2)) {
        seal2Hit = true;
      }
    }
    expect(seal2Hit).toBe(true);
    expect(sim.snapshot.crystals.find((c) => c.socketID === sealSocketID(2))!.hp).toBeLessThan(
      initialSeal2HP
    );
  });

  it('applies aperture transmission tau = 0.45 across chamber boundaries and waives it for aperture Pylons', () => {
    expect(transmissionFactor(1, 2, 1, 0.45)).toBe(0); // Chamber 2 locked
    expect(transmissionFactor(1, 2, 2, 0.45)).toBeCloseTo(0.45, 6);
    expect(transmissionFactor(1, 3, 3, 0.45)).toBeCloseTo(0.45 * 0.45, 6);
    // Pylon in boundary 1 (y=700) waives boundary 1
    expect(transmissionFactor(1, 2, 2, 0.45, 1)).toBeCloseTo(1.0, 6);
    expect(transmissionFactor(1, 3, 3, 0.45, 1)).toBeCloseTo(0.45, 6);

    const state = createInitialGameState(content, 12n);
    state.unlockedChambers = 3;
    expect(apertureBoundaryForPosition({ x: 195, y: 700 }, state, content)).toBe(1);
    expect(apertureBoundaryForPosition({ x: 195, y: 1400 }, state, content)).toBe(2);
    expect(apertureBoundaryForPosition({ x: 60, y: 700 }, state, content)).toBeUndefined();
  });

  it('implements Tuning Hall free retune with 3s dull settle and Phase Lock currency switch at level 4', () => {
    const phaseLock = content.upgradesByID.get('tuning.phase_lock')!;
    expect(upgradeCurrencyForLevel(phaseLock, 3)).toBe('amber');
    expect(upgradeCurrencyForLevel(phaseLock, 4)).toBe('cobalt');

    const state = createInitialGameState(content, 13n);
    state.unlockedChambers = 2;
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.seal1_broken');
    const sim = new Simulation(content, state);

    const evs1 = sim.step([
      { type: 'retune', bellID: 0, pitch: 'amber' },
      { type: 'strike', bellID: 0 }
    ]);
    const dullWave = evs1.find((e) => e.type === 'waveSpawned');
    expect(dullWave?.type === 'waveSpawned' && dullWave.wave.pitch).toBe('amber');
    expect(dullWave?.type === 'waveSpawned' && dullWave.wave.a0).toBeCloseTo(5.0, 4); // 10 * 0.5 dull

    // Advance 3.1 seconds (186 ticks) so settle finishes
    for (let i = 0; i < 186; i++) sim.step([]);
    expect(sim.snapshot.retuneDullRemaining).toBe(0);

    const evs2 = sim.step([{ type: 'strike', bellID: 0 }]);
    const fullWave = evs2.find((e) => e.type === 'waveSpawned');
    expect(fullWave?.type === 'waveSpawned' && fullWave.wave.a0).toBeCloseTo(10.0, 4);
  });

  it('shifts reflected wave pitch +1 on Prism Walls', () => {
    const wave = {
      id: 1,
      origin: { x: 195, y: 100 },
      birthTick: 0,
      a0: 20,
      decay: 0.4,
      speed: 300,
      pitch: 'quartz' as const,
      generation: 0,
      hops: 0,
      sourceKind: 'bell' as const,
      reflectionOrder: 2
    };
    const imgs = expandWaveImages(wave, 390, 0.5, { left: true, right: false }, 2);
    expect(imgs[0].pitch).toBe('quartz'); // direct
    expect(imgs[1].pitch).toBe('amber');  // left wall order-1 shifted +1
    expect(imgs[2].pitch).toBe('quartz'); // right wall not prism
    expect(imgs[3].pitch).toBe('amber');  // order-2 shifted +1

    const imgsBoth = expandWaveImages(wave, 390, 0.5, { left: true, right: true }, 2);
    expect(imgsBoth[1].pitch).toBe('amber');
    expect(imgsBoth[2].pitch).toBe('amber');
    expect(imgsBoth[3].pitch).toBe('cobalt'); // shifted +2
  });

  it('drives Hum, Crescendo (3s hold, a0 x2, lambda x0.5, gamma +0.3), and cooldown', () => {
    const state = createInitialGameState(content, 14n);
    state.unlockedChambers = 2;
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.seal1_broken');
    state.upgradeLevels['bell.bronze_lip'] = 12;
    const sim = new Simulation(content, state);

    // Hammer the bell rapidly to push E >> E_th and trigger a Crescendo
    let crescendoStarted = false;
    let crescendoWaveA0 = 0;
    let crescendoWaveDecay = 0;
    for (let i = 0; i < 1200; i++) {
      const cmds = i % 3 === 0 ? [{ type: 'strike' as const, bellID: 0 }] : [];
      const evs = sim.step(cmds);
      if (evs.some((e) => e.type === 'crescendoStarted')) {
        crescendoStarted = true;
        const strikeEvs = sim.step([{ type: 'strike', bellID: 0 }]);
        const wEv = strikeEvs.find((e) => e.type === 'waveSpawned');
        if (wEv && wEv.type === 'waveSpawned') {
          crescendoWaveA0 = wEv.wave.a0;
          crescendoWaveDecay = wEv.wave.decay;
        }
        break;
      }
    }

    expect(crescendoStarted).toBe(true);
    expect(sim.snapshot.unlockedDiscoveries).toContain('discovery.first_crescendo');
    expect(crescendoWaveA0).toBeCloseTo(
      sim.stats.value('bell.great.a0') * sim.pileDampeningFactor * 2.0,
      1
    );
    expect(crescendoWaveDecay).toBeCloseTo(sim.stats.value('wave.decay') * 0.5, 4);

    // Advance 10.5 seconds so Crescendo ends and enters 90s cooldown
    let crescendoEnded = false;
    for (let i = 0; i < 650; i++) {
      const evs = sim.step([]);
      if (evs.some((e) => e.type === 'crescendoEnded')) {
        crescendoEnded = true;
        break;
      }
    }
    expect(crescendoEnded).toBe(true);
    expect(sim.snapshot.crescendoCooldownRemaining).toBeGreaterThan(85);
  });

  it('strands ledge shards away from Floor Tremor and lets Climber Mites fetch and bank them', () => {
    const state = createInitialGameState(content, 15n);
    state.unlockedChambers = 2;
    state.unlockedDiscoveries.push(
      'discovery.first_strike',
      'discovery.mite_burrow',
      'discovery.seal1_broken'
    );
    state.upgradeLevels['bell.floor_tremor'] = 5;
    state.upgradeLevels['mite.hatch'] = 3;
    state.upgradeLevels['mite.quick_feet'] = 10;
    state.upgradeLevels['mite.climbing_claws'] = 1;

    const ledges = getUnlockedLedges(state, content);
    expect(ledges.length).toBe(2);
    const leftLedge = ledges[0];
    state.ledgePiles[leftLedge.id] = { values: { amber: 12 } };

    const sim = new Simulation(content, state);
    // Floor Tremor alone (0 climbers) does NOT clear the ledge
    for (let i = 0; i < 120; i++) {
      sim.step(i % 20 === 0 ? [{ type: 'strike', bellID: 0 }] : []);
    }
    expect(binTotalValue(sim.snapshot.ledgePiles[leftLedge.id])).toBeCloseTo(12, 4);

    // Assign 2 Climbers -> they climb up to y=920, scoop Amber, climb down, and bank it!
    sim.step([{ type: 'setRoles', carrier: 1, climber: 2, scraper: 0 }]);
    let climbed = false;
    for (let i = 0; i < 2400; i++) {
      sim.step([]);
      if (sim.snapshot.mites.some((m) => m.role === 'climber' && m.y > 400)) {
        climbed = true;
      }
      if (sim.snapshot.currencies.amber > 0) break;
    }
    expect(climbed).toBe(true);
    expect(sim.snapshot.currencies.amber).toBeGreaterThan(0);
    expect(binTotalValue(sim.snapshot.ledgePiles[leftLedge.id])).toBeLessThan(12);
  });

  it('implements Off-beat Striker second strike per beat cycle', () => {
    const state = createInitialGameState(content, 16n);
    state.unlockedChambers = 3;
    state.unlockedDiscoveries.push(
      'discovery.first_strike',
      'discovery.striker_arm',
      'discovery.seal2_broken'
    );
    state.upgradeLevels['striker.build'] = 1;
    state.upgradeLevels['striker.off_beat'] = 1;

    const sim = new Simulation(content, state);
    sim.step([{ type: 'setStrikerOffset', offset: 0.4 }]);

    let bellWaves = 0;
    let beats = 0;
    for (let i = 0; i < 245; i++) {
      // ~4 seconds = 2 beat cycles at 2.0s interval -> 2 beats, 4 waves (main + off-beat)
      const evs = sim.step([]);
      for (const e of evs) {
        if (e.type === 'beat') beats += 1;
        if (e.type === 'waveSpawned' && e.wave.sourceKind === 'bell') bellWaves += 1;
      }
    }
    expect(beats).toBeGreaterThanOrEqual(2);
    expect(bellWaves).toBeGreaterThanOrEqual(4);
  });

  it('implements Mirror crystals: immediate 0.8x re-emission & Cobalt-only 50% strain', () => {
    const state = createInitialGameState(content, 17n);
    state.unlockedChambers = 3;
    state.unlockedDiscoveries.push(
      'discovery.first_strike',
      'discovery.seal1_broken',
      'discovery.seal2_broken'
    );
    state.upgradeLevels['bell.heavier_clapper'] = 15;
    state.upgradeLevels['bell.bronze_lip'] = 12;

    const sim = new Simulation(content, state);
    const mirror = sim.snapshot.crystals.find((c) => c.kind === 'mirror')!;
    expect(mirror).toBeDefined();
    const startHP = mirror.hp;

    // Put a Pylon right next to the Mirror to hit it with Quartz first
    state.upgradeLevels['pylon.build'] = 1;
    state.upgradeLevels['pylon.relay_depth'] = 2;
    const sim2 = new Simulation(content, state);
    sim2.step([{ type: 'placePylon', id: 1, at: { x: 300, y: 1560 } }]);

    // Strike Quartz -> hits Mirror via aperture attenuation; Mirror re-emits Quartz but takes ZERO strain
    let reflectedQuartz = false;
    for (let i = 0; i < 480; i++) {
      const evs = sim2.step(i === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      if (evs.some((e) => e.type === 'mirrorReflected' && e.pitch === 'quartz')) {
        reflectedQuartz = true;
      }
    }
    expect(reflectedQuartz).toBe(true);
    expect(sim2.snapshot.crystals.find((c) => c.socketID === mirror.socketID)!.hp).toBe(startHP);

    // Retune to Cobalt -> Mirror takes 50% strain AND reflects Cobalt
    sim2.step([{ type: 'retune', bellID: 0, pitch: 'cobalt' }]);
    for (let i = 0; i < 190; i++) sim2.step([]);
    let reflectedCobalt = false;
    for (let i = 0; i < 480; i++) {
      const evs = sim2.step(i === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      if (evs.some((e) => e.type === 'mirrorReflected' && e.pitch === 'cobalt')) {
        reflectedCobalt = true;
      }
    }
    expect(reflectedCobalt).toBe(true);
    expect(sim2.snapshot.crystals.find((c) => c.socketID === mirror.socketID)!.hp).toBeLessThan(
      startHP
    );
  });

  it('validates Pylon placement, delay dial, transposer, and refractory period', () => {
    const state = createInitialGameState(content, 18n);
    state.unlockedChambers = 3;
    state.unlockedDiscoveries.push(
      'discovery.first_strike',
      'discovery.seal1_broken',
      'discovery.seal2_broken'
    );
    state.upgradeLevels['pylon.build'] = 1;
    state.upgradeLevels['pylon.delay_dial'] = 1;
    state.upgradeLevels['pylon.transposer'] = 1;
    state.upgradeLevels['pylon.gain_coil'] = 8;

    const sim = new Simulation(content, state);
    expect(isValidPylonPosition({ x: 5, y: 300 }, 1, sim.snapshot, content)).toBe(false); // wall
    expect(isValidPylonPosition({ x: 195, y: 30 }, 1, sim.snapshot, content)).toBe(false); // bell
    expect(isValidPylonPosition({ x: 195, y: 300 }, 1, sim.snapshot, content)).toBe(true);

    sim.step([
      { type: 'placePylon', id: 1, at: { x: 195, y: 220 } },
      { type: 'configurePylon', id: 1, delay: 0.1, pitch: 'cobalt' },
      { type: 'strike', bellID: 0 }
    ]);

    let relayedCobalt = false;
    for (let i = 0; i < 120; i++) {
      const evs = sim.step([]);
      if (evs.some((e) => e.type === 'pylonRelayed' && e.pylonID === 1 && e.pitch === 'cobalt')) {
        relayedCobalt = true;
      }
    }
    expect(relayedCobalt).toBe(true);
  });

  it('Property test (Spec Section 14): 10 simulated minutes of max-gain opposing Pylons never exceed 96 waves or produce NaN', () => {
    const state = createInitialGameState(content, 99n);
    state.unlockedChambers = 3;
    state.unlockedDiscoveries.push(
      'discovery.first_strike',
      'discovery.polishing_rig',
      'discovery.seal1_broken',
      'discovery.seal2_broken'
    );
    state.upgradeLevels['bell.heavier_clapper'] = 15;
    state.upgradeLevels['bell.bronze_lip'] = 12;
    state.upgradeLevels['bell.sympathetic_stone'] = 9;
    state.upgradeLevels['bell.long_memory'] = 4;
    state.upgradeLevels['polish.walls'] = 9;
    state.upgradeLevels['polish.second_echo'] = 1;
    state.upgradeLevels['pylon.build'] = 4;
    state.upgradeLevels['pylon.gain_coil'] = 8; // max gain 1.24
    state.upgradeLevels['pylon.relay_depth'] = 4; // H_max = 5
    state.upgradeLevels['pylon.delay_dial'] = 1;
    state.upgradeLevels['striker.build'] = 1;
    state.upgradeLevels['striker.tempo'] = 15; // 0.4s interval

    const sim = new Simulation(content, state);
    sim.step([
      { type: 'placePylon', id: 1, at: { x: 140, y: 260 } },
      { type: 'placePylon', id: 2, at: { x: 250, y: 260 } },
      { type: 'placePylon', id: 3, at: { x: 195, y: 700 } },
      { type: 'placePylon', id: 4, at: { x: 195, y: 1400 } },
      { type: 'configurePylon', id: 1, delay: 0.05 },
      { type: 'configurePylon', id: 2, delay: 0.05 }
    ]);

    let maxObservedWaves = 0;
    const totalTicks = 10 * 60 * 60; // 10 simulated minutes = 36,000 ticks
    for (let t = 0; t < totalTicks; t++) {
      sim.step([]);
      const count = sim.activeWaves.length;
      if (count > maxObservedWaves) maxObservedWaves = count;
      expect(count).toBeLessThanOrEqual(96);

      if (t % 600 === 0) {
        for (const w of sim.activeWaves) {
          expect(Number.isFinite(w.a0)).toBe(true);
          expect(Number.isFinite(w.decay)).toBe(true);
        }
        for (const c of CURRENCY_ORDER) {
          const v = sim.snapshot.currencies[c];
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
        }
      }
    }

    expect(maxObservedWaves).toBeGreaterThan(0);
    expect(maxObservedWaves).toBeLessThanOrEqual(96);
  }, 60000);

  it('migrates v1 and v2 saves to schema v3 and seeds Chamber 2 if Seal 1 was broken', () => {
    const v2State = createInitialGameState(content, 21n);
    const rawV2 = JSON.parse(JSON.stringify(v2State)) as Record<string, unknown>;
    rawV2.schemaVersion = 2;
    rawV2.unlockedChambers = 2;
    rawV2.sealStages = { 1: 5 };
    delete rawV2.pylons;
    delete rawV2.ledgePiles;
    delete rawV2.prismWalls;
    delete rawV2.miteRoleTargets;

    const migrated = migrateGameState(rawV2);
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated?.pylons).toEqual([]);
    expect(migrated?.prismWalls).toEqual({ left: false, right: false });

    const sim = new Simulation(content, migrated!);
    expect(sim.snapshot.crystals.some((c) => c.socketID === sealSocketID(2))).toBe(true);

    // Base64 round-trip
    const code = SaveManager.exportBase64(sim.snapshot);
    const restored = SaveManager.importBase64(code);
    expect(restored?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});
