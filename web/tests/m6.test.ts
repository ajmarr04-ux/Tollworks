import { describe, expect, it } from 'vitest';
import { WebAudioEngine } from '../src/audio/WebAudioEngine';
import { WebHaptics } from '../src/audio/WebHaptics';
import { loadContentDB } from '../src/core/content';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { canTriggerHoldToRingTrueStrike } from '../src/core/strikerSystem';
import type { GameState } from '../src/core/types';
import { CURRENT_SCHEMA_VERSION } from '../src/core/types';
import { createDefaultSettings, migrateGameState, SaveManager } from '../src/persistence/SaveManager';
import { STRINGS } from '../src/ui/strings';

const content = loadContentDB();

describe('M6 Ship — Accessibility, Audio/Haptics, Migrations & Determinism', () => {
  it('chained migrations v1 -> v2 -> v3 -> v4 -> v5 preserve player progress cleanly', () => {
    const base = createInitialGameState(content, 99n);
    base.currencies.quartz = 1234;
    base.lifetimeCurrencies.quartz = 5678;
    base.upgradeLevels['bell.heavier_clapper'] = 4;

    // Historical v1 fixture (omits v2..v5 fields)
    const v1Fixture: Partial<GameState> = {
      schemaVersion: 1,
      tick: 1200,
      rngStateHex: base.rngStateHex,
      currencies: { ...base.currencies },
      lifetimeCurrencies: { ...base.lifetimeCurrencies },
      upgradeLevels: { ...base.upgradeLevels },
      unlockedDiscoveries: ['discovery.first_strike', 'discovery.mite_burrow'],
      unlockedChambers: 1,
      greatBellPitch: 'quartz',
      crystals: base.crystals.filter((c) => c.kind !== 'seal'),
      floorHeightmap: base.floorHeightmap,
      mites: base.mites,
      striker: {
        beatTimer: 1.0,
        beatConsumed: false,
        timeSinceLastBeat: 0.2,
        timeSinceLastTouch: 0,
        offbeatOffset: 0.5,
        offbeatFiredThisCycle: false
      },
      humLevel: 0
    };

    const migrated = migrateGameState(v1Fixture);
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated!.currencies.quartz).toBe(1234);
    expect(migrated!.upgradeLevels['bell.heavier_clapper']).toBe(4);
    expect(migrated!.sealStages).toEqual({});
    expect(migrated!.prismWalls).toEqual({ left: false, right: false });
    expect(migrated!.pylons).toEqual([]);
    expect(migrated!.mossSegments).toEqual([]);
    expect(migrated!.forge).toBeDefined();
    expect(migrated!.loom).toBeDefined();
    expect(migrated!.timbrePerks).toEqual({});
    expect(migrated!.lidBroken).toBe(false);
    expect(migrated!.stats.runElapsedSec).toBeCloseTo(20, 5);

    // Migrated state boots cleanly in Simulation and seeds Seal 1
    const sim = new Simulation(content, migrated!);
    expect(sim.snapshot.crystals.some((c) => c.kind === 'seal')).toBe(true);
  });

  it('save -> load -> save produces byte-identical canonical GameState JSON', () => {
    const sim = new Simulation(content, createInitialGameState(content, 777n));
    for (let i = 0; i < 600; i++) {
      sim.step(i % 30 === 0 ? [{ type: 'strike', bellID: 0 }] : []);
    }

    const code1 = SaveManager.exportBase64(sim.snapshot);
    const loaded1 = SaveManager.importBase64(code1);
    expect(loaded1).not.toBeNull();
    const sim2 = new Simulation(content, loaded1!);
    const json1 = JSON.stringify(sim.snapshot);
    const json2 = JSON.stringify(sim2.snapshot);
    expect(json2).toBe(json1);
    expect(sim2.deterministicHash()).toBe(sim.deterministicHash());
  });

  it('Hold-to-ring accessibility (Spec §9) triggers guaranteed True Strikes on Striker beats without manual timing', () => {
    const state = createInitialGameState(content, 512n);
    state.unlockedDiscoveries.push('discovery.striker_arm');
    state.upgradeLevels['striker.build'] = 1;
    const sim = new Simulation(content, state);

    let trueStrikes = 0;
    let beats = 0;
    // Simulate 15 seconds of holding the lower 25% zone
    for (let t = 0; t < 15 * 60; t++) {
      const cmds = canTriggerHoldToRingTrueStrike(sim.snapshot, sim.stats)
        ? [{ type: 'strike' as const, bellID: 0 }]
        : [];
      const events = sim.step(cmds);
      for (const ev of events) {
        if (ev.type === 'trueStrike') trueStrikes += 1;
        if (ev.type === 'beat') beats += 1;
      }
    }

    expect(beats).toBeGreaterThanOrEqual(5);
    expect(trueStrikes).toBeGreaterThanOrEqual(beats - 1);
  });

  it('WebAudioEngine shimmer bed crossfades strictly above 12 fractures/sec and loudnessGain is bounded', () => {
    expect(WebAudioEngine.shimmerGainForRate(0)).toBe(0);
    expect(WebAudioEngine.shimmerGainForRate(12)).toBe(0);
    expect(WebAudioEngine.shimmerGainForRate(13)).toBeGreaterThan(0);
    expect(WebAudioEngine.shimmerGainForRate(50)).toBeLessThanOrEqual(0.11);
    expect(WebAudioEngine.shimmerGainForRate(Number.NaN)).toBe(0);

    expect(WebAudioEngine.loudnessGain(0)).toBe(0.1);
    expect(WebAudioEngine.loudnessGain(1e12)).toBe(1.0);
    expect(WebAudioEngine.loudnessGain(Number.NaN)).toBe(0.1);
  });

  it('WebHaptics degrades cleanly in headless environments and respects enabled flag', () => {
    const haptics = new WebHaptics();
    expect(haptics.isEnabled).toBe(true);
    haptics.isEnabled = false;
    expect(() => haptics.playStrike(100, true)).not.toThrow();
    expect(() => haptics.handleEvent({ type: 'lidBroken', elapsedSec: 100 })).not.toThrow();
  });

  it('UserSettings defaults and diagnostics summary are well-formed and non-PII', () => {
    const defaults = createDefaultSettings(true);
    expect(defaults.reduceMotion).toBe(true);
    expect(defaults.holdToRing).toBe(false);
    expect(defaults.highContrastRings).toBe(false);
    expect(defaults.batterySaver).toBe(false);
    expect(defaults.soundEnabled).toBe(true);
    expect(defaults.strikerTickEnabled).toBe(true);

    const state = createInitialGameState(content, 1n);
    const diagJson = SaveManager.buildDiagnostics(state, defaults);
    const parsed = JSON.parse(diagJson) as Record<string, unknown>;
    expect(parsed.app).toBe('Tollworks PWA');
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.unlockedChambers).toBe(1);
    expect(STRINGS.aria.cavernSummary(60, 9, 'Seal 2 at stage 3 of 5', false)).toContain(
      'Hum 60 percent'
    );
  });
});
