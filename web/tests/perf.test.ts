import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import type { Pitch, ShardParticle, Wave } from '../src/core/types';
import { PITCH_ORDER } from '../src/core/types';

const content = loadContentDB();

describe('M6 Performance Budget (Spec Section 10 & 14)', () => {
  it('worst-case load (96 waves, 2nd-order images, 80 crystals, 400 shards, 60 Mites) stays <= 2.0 ms/step', () => {
    const state = createInitialGameState(content, 4242n);
    state.unlockedChambers = 5;
    state.unlockedDiscoveries = content.discoveries.map((d) => d.id);
    // Max wall reflectivity so 1st- and 2nd-order images are active
    state.upgradeLevels['polish.walls'] = 9;
    state.upgradeLevels['polish.prism_wall'] = 2;
    state.upgradeLevels['bell.heavier_clapper'] = 15;
    state.upgradeLevels['bell.sympathetic_stone'] = 8;
    state.upgradeLevels['striker.build'] = 1;
    state.upgradeLevels['mite.hatch'] = 60;
    state.miteRoleTargets = { climber: 12, scraper: 8 };
    state.prismWalls = { left: true, right: true };

    const sim = new Simulation(content, state);

    // Pad real unlocked chamber sockets up to exactly 80 standing crystals (Spec Section 10)
    const crystals = sim.snapshot.crystals;
    let extraIdx = 0;
    while (crystals.length < 80) {
      const ch = (extraIdx % 5) + 1;
      const pitch: Pitch = PITCH_ORDER[ch - 1];
      const side = extraIdx % 2 === 0 ? 18 : content.constants.world.width - 18;
      const y = (ch - 1) * content.constants.world.chamberHeight + 80 + ((extraIdx * 37) % 520);
      crystals.push({
        socketID: 2000 + extraIdx,
        chamberIndex: ch,
        position: { x: side, y },
        pitch,
        kind: 'plain',
        hp: 1e9,
        maxHP: 1e9,
        charge: 0,
        yieldAmount: 10,
        regrowTimer: 0,
        isAlive: true
      });
      extraIdx += 1;
    }

    // Inject 96 active waves and 400 airborne shards directly into the live simulation pools
    const wavesArr = sim.activeWaves as Wave[];
    for (let i = 0; i < 96; i++) {
      wavesArr.push({
        id: 10000 + i,
        origin: {
          x: 60 + ((i * 29) % 270),
          y: 40 + ((i * 43) % 3200)
        },
        pitch: PITCH_ORDER[i % 5],
        a0: 800,
        decay: 0.0005,
        speed: 320,
        birthTick: Math.max(0, sim.snapshot.tick - (i % 40)),
        generation: 0,
        hops: 0,
        sourceKind: 'bell',
        reflectionOrder: 0
      });
    }

    const shardsArr = sim.airborneShards as ShardParticle[];
    for (let i = 0; i < 400; i++) {
      shardsArr.push({
        id: 20000 + i,
        position: {
          x: 40 + ((i * 17) % 310),
          y: 60 + ((i * 23) % 2800)
        },
        velocity: {
          x: ((i % 7) - 3) * 18,
          y: 30 + (i % 5) * 12
        },
        pitch: PITCH_ORDER[i % 5],
        value: 1
      });
    }

    expect(sim.activeWaves.length).toBe(96);
    expect(sim.airborneShards.length).toBe(400);
    expect(sim.snapshot.crystals.length).toBeGreaterThanOrEqual(80);
    expect(sim.snapshot.mites.length).toBe(60);

    // Warm up JIT
    for (let t = 0; t < 30; t++) {
      sim.step([]);
    }

    // Measure 240 worst-case ticks (4 simulated seconds) keeping wave pool saturated
    const sampleTicks = 240;
    const t0 = performance.now();
    for (let t = 0; t < sampleTicks; t++) {
      const cmds = t % 6 === 0 ? [{ type: 'strike' as const, bellID: 0 }] : [];
      sim.step(cmds);
    }
    const elapsedMs = performance.now() - t0;
    const meanMs = elapsedMs / sampleTicks;

    console.info(
      `M6 Worst-Case Perf: mean=${meanMs.toFixed(3)} ms/step (${sampleTicks} ticks in ${elapsedMs.toFixed(1)} ms)`
    );

    // Hard limits & safety invariants
    expect(sim.activeWaves.length).toBeLessThanOrEqual(content.constants.waves.maxActiveSimWaves);
    expect(sim.airborneShards.length).toBeLessThanOrEqual(
      content.constants.shards.maxAirborneParticles
    );
    expect(Number.isFinite(sim.snapshot.currencies.quartz)).toBe(true);
    expect(meanMs).toBeLessThanOrEqual(2.0);
  }, 30_000);
});
