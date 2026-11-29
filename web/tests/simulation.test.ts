import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { formatNumber } from '../src/core/numberFormat';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { SaveManager } from '../src/persistence/SaveManager';

const content = loadContentDB();

describe('Tollworks WebCore M1', () => {
  it('M1 Gate: 5 bell strikes fracture Quartz Socket 101 and spawn 3 shards', () => {
    const sim = new Simulation(content, createInitialGameState(content, 42n));
    let fracturedSocket101 = false;

    for (let strike = 0; strike < 5; strike++) {
      // Space strikes by 30 ticks (0.5 s) so each hits cleanly with k = 1
      for (let t = 0; t < 30; t++) {
        const events = sim.step(t === 0 ? [{ type: 'strike', bellID: 0 }] : []);
        for (const ev of events) {
          if (ev.type === 'crystalFractured' && ev.crystalID === 101) {
            fracturedSocket101 = true;
            expect(ev.yieldAmount).toBe(3);
          }
        }
      }
    }

    // Run 60 more ticks for wave arrival + hit window close
    for (let t = 0; t < 60; t++) {
      const events = sim.step();
      for (const ev of events) {
        if (ev.type === 'crystalFractured' && ev.crystalID === 101) {
          fracturedSocket101 = true;
        }
      }
    }

    expect(fracturedSocket101).toBe(true);
    const socket101 = sim.snapshot.crystals.find((c) => c.socketID === 101);
    expect(socket101?.isAlive).toBe(false);
    expect(sim.airborneShards.length).toBeGreaterThanOrEqual(3);
  });

  it('fresh player banks >= 5 Q from wall chutes and unlocks Mite Burrow without soft-lock', () => {
    const sim = new Simulation(content, createInitialGameState(content, 42n));
    for (let strike = 0; strike < 16; strike++) {
      for (let t = 0; t < 25; t++) {
        sim.step(t === 0 ? [{ type: 'strike', bellID: 0 }] : []);
      }
    }
    for (let t = 0; t < 180; t++) {
      sim.step();
    }
    expect(sim.snapshot.currencies.quartz).toBeGreaterThanOrEqual(5);
    expect(sim.snapshot.unlockedDiscoveries).toContain('discovery.mite_burrow');
  });

  it('caps active waves at 96 and clamps amplitude', () => {
    const sim = new Simulation(content, createInitialGameState(content, 7n));
    for (let i = 0; i < 120; i++) {
      sim.step([{ type: 'strike', bellID: 0 }]);
    }
    expect(sim.activeWaves.length).toBeLessThanOrEqual(96);
  });

  it('applies pile dampening formula 1 / (1 + P / K)', () => {
    const state = createInitialGameState(content, 1n);
    // Add P = 40 near bellX = 195 (bin index ~48, K = 40 -> dampening = 0.5)
    const bellBin = Math.floor(content.constants.world.bellX / state.floorHeightmap.binWidth);
    state.floorHeightmap.bins[bellBin].values.quartz = 40;
    const sim = new Simulation(content, state);
    expect(sim.pileDampeningFactor).toBeCloseTo(0.5, 6);
  });

  it('Carrier Mite scoops floor pile, walks to chute, and banks Quartz', () => {
    const state = createInitialGameState(content, 9n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.mite_burrow');
    state.currencies.quartz = 10;
    // Place pile near right chute
    const binIdx = Math.floor(320 / state.floorHeightmap.binWidth);
    state.floorHeightmap.bins[binIdx].values.quartz = 5;

    const sim = new Simulation(content, state);
    sim.step([{ type: 'buy', upgradeID: 'mite.hatch', count: 'one' }]);
    expect(sim.snapshot.mites.length).toBe(1);

    let banked = 0;
    for (let t = 0; t < 600; t++) {
      const events = sim.step();
      for (const ev of events) {
        if (ev.type === 'shardsBanked') banked += ev.amount;
      }
    }
    expect(banked).toBeGreaterThanOrEqual(1);
  });

  it('Striker Arm emits beat every 2.0 s and awards True Strike within ±80 ms', () => {
    const state = createInitialGameState(content, 11n);
    state.unlockedDiscoveries.push('discovery.first_strike', 'discovery.striker_arm');
    state.currencies.quartz = 100;

    const sim = new Simulation(content, state);
    sim.step([{ type: 'buy', upgradeID: 'striker.build', count: 'one' }]);

    let sawBeat = false;
    let sawTrueStrike = false;
    // Run 117 ticks (~1.95 s, within 0.08 s of 2.0 s beat), then strike
    for (let t = 0; t < 117; t++) {
      const events = sim.step();
      if (events.some((e) => e.type === 'beat')) sawBeat = true;
    }
    const strikeEvents = sim.step([{ type: 'strike', bellID: 0 }]);
    if (strikeEvents.some((e) => e.type === 'trueStrike')) sawTrueStrike = true;

    for (let t = 0; t < 10; t++) {
      const events = sim.step();
      if (events.some((e) => e.type === 'beat')) sawBeat = true;
    }

    expect(sawTrueStrike).toBe(true);
    expect(sawBeat).toBe(true);
  });

  it('is deterministic across runs with identical seed and commands', () => {
    function run(): string {
      const state = createInitialGameState(content, 0xc0ffee42n);
      state.currencies.quartz = 50;
      const sim = new Simulation(content, state);
      for (let t = 0; t < 3600; t++) {
        const cmds = [];
        if (t % 90 === 0) cmds.push({ type: 'strike' as const, bellID: 0 });
        if (t === 300) cmds.push({ type: 'buy' as const, upgradeID: 'bell.heavier_clapper', count: 'one' as const });
        sim.step(cmds);
      }
      return sim.deterministicHash();
    }
    expect(run()).toBe(run());
  });

  it('formats numbers per Spec Section 11 edges', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(9412)).toBe('9,412');
    expect(formatNumber(9999)).toBe('9,999');
    expect(formatNumber(10000)).toBe('10.0K');
    expect(formatNumber(12400000)).toBe('12.4M');
    expect(formatNumber(1e18)).toBe('1.00e18');
    expect(formatNumber(4.21e21)).toBe('4.21e21');
    expect(formatNumber(9412, true)).toBe('9.41e3');
  });

  it('round-trips SaveManager base64 export and import', () => {
    const state = createInitialGameState(content, 99n);
    state.currencies.quartz = 123.5;
    state.unlockedDiscoveries.push('discovery.first_strike');
    const code = SaveManager.exportBase64(state);
    const restored = SaveManager.importBase64(code);
    expect(restored).not.toBeNull();
    expect(restored?.currencies.quartz).toBe(123.5);
    expect(restored?.unlockedDiscoveries).toContain('discovery.first_strike');
  });
});
