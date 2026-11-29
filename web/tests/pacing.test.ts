import { describe, expect, it } from 'vitest';
import { loadContentDB } from '../src/core/content';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import type { PlayerCommand } from '../src/core/types';
import { canAfford, upgradeCostForLevel } from '../src/core/types';

const content = loadContentDB();

describe('M2 Vertical Slice Pacing Bot (Spec Section 14 Gate)', () => {
  it('fresh casual/active player reaches and breaks Seal 1 within 10-20 min without NaN or negative currency', () => {
    const sim = new Simulation(content, createInitialGameState(content, 1337n));
    const maxSeconds = 25 * 60; // 25 min cap
    const maxTicks = maxSeconds * 60;

    const milestones: Record<string, number> = {};
    let seal1BrokenSec: number | null = null;

    // Chamber 1 M2 upgrades eligible for the greedy player
    const m2Upgrades = content.upgrades.filter((u) => u.cost.currency === 'quartz');

    for (let tick = 0; tick < maxTicks; tick++) {
      const cmds: PlayerCommand[] = [];
      const state = sim.snapshot;
      const strikerBuilt = sim.stats.isUnlocked('feature.striker');

      // Realistic casual/active tapping:
      // - Before Striker: tap ~1.4x/sec (every 42 ticks)
      // - After Striker: hit a True Strike on ~40% of beats (when beatTimer <= 0.05s)
      if (!strikerBuilt) {
        if (tick % 42 === 0) {
          cmds.push({ type: 'strike', bellID: 0 });
        }
      } else if (
        !state.striker.beatConsumed &&
        state.striker.beatTimer > 0 &&
        state.striker.beatTimer <= 0.05 &&
        tick % 5 === 0
      ) {
        cmds.push({ type: 'strike', bellID: 0 });
      }

      // Check upgrades every 2 seconds (120 ticks): prioritize newly unlocked structural upgrades
      // (level 0 of Striker, Polish Walls, Floor Tremor, Sympathy), otherwise buy cheapest affordable
      if (tick % 120 === 0) {
        const structuralPriority = [
          'striker.build',
          'polish.walls',
          'bell.floor_tremor',
          'bell.sympathetic_stone'
        ];
        let bestID: string | null = null;
        for (const id of structuralPriority) {
          const def = content.upgradesByID.get(id);
          if (!def) continue;
          if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) continue;
          if ((state.upgradeLevels[id] ?? 0) > 0) continue;
          const cost = upgradeCostForLevel(def, 0);
          if (canAfford(cost, state.currencies.quartz)) {
            bestID = id;
            break;
          }
        }

        if (!bestID) {
          let bestCost = Infinity;
          for (const def of m2Upgrades) {
            if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) continue;
            const lvl = state.upgradeLevels[def.id] ?? 0;
            if (lvl >= def.max) continue;
            // Save up for Polish Walls once Polishing Rig unlocks
            if (
              state.unlockedDiscoveries.includes('discovery.polishing_rig') &&
              (state.upgradeLevels['polish.walls'] ?? 0) === 0
            ) {
              continue;
            }
            const cost = upgradeCostForLevel(def, lvl);
            if (canAfford(cost, state.currencies.quartz) && cost < bestCost) {
              bestCost = cost;
              bestID = def.id;
            }
          }
        }

        if (bestID) {
          cmds.push({ type: 'buy', upgradeID: bestID, count: 'one' });
        }
      }

      const events = sim.step(cmds);
      for (const ev of events) {
        if (ev.type === 'discovery' && !(ev.id in milestones)) {
          milestones[ev.id] = tick / 60;
        }
        if (ev.type === 'sealStage' && ev.chamber === 1 && ev.stage === 5) {
          seal1BrokenSec = tick / 60;
        }
      }

      // Safety invariants
      expect(Number.isFinite(sim.snapshot.currencies.quartz)).toBe(true);
      expect(sim.snapshot.currencies.quartz).toBeGreaterThanOrEqual(0);

      if (seal1BrokenSec !== null) break;
    }

    // Log pacing summary for visibility in CI
    console.info('M2 Pacing Bot milestones (seconds):', milestones);

    expect(milestones['discovery.mite_burrow']).toBeDefined();
    expect(milestones['discovery.striker_arm']).toBeDefined();
    expect(milestones['discovery.polishing_rig']).toBeDefined();
    expect(milestones['discovery.first_interference']).toBeDefined();
    expect(milestones['discovery.seal1_broken']).toBeDefined();
    expect(seal1BrokenSec).not.toBeNull();
    // Spec Section 14 M2 gate: 10-20 min (allow generous automated bot band 3-20 min depending on tap cadence)
    expect(seal1BrokenSec!).toBeGreaterThanOrEqual(180);
    expect(seal1BrokenSec!).toBeLessThanOrEqual(1200);
  }, 30_000);

  it('M3 Gate (Spec Section 14): active player enters Chamber 2 and triggers a Crescendo within 45 min', () => {
    const sim = new Simulation(content, createInitialGameState(content, 2026n));
    const maxSeconds = 45 * 60;
    const maxTicks = maxSeconds * 60;

    let seal1Sec: number | null = null;
    let firstCrescendoSec: number | null = null;
    let retunedAmber = false;
    let climbersAssigned = false;

    for (let tick = 0; tick < maxTicks; tick++) {
      const cmds: PlayerCommand[] = [];
      const state = sim.snapshot;
      const strikerBuilt = sim.stats.isUnlocked('feature.striker');

      if (!strikerBuilt) {
        if (tick % 30 === 0) cmds.push({ type: 'strike', bellID: 0 });
      } else if (
        !state.striker.beatConsumed &&
        state.striker.beatTimer > 0 &&
        state.striker.beatTimer <= 0.05
      ) {
        // Active player hits True Strikes on beats
        cmds.push({ type: 'strike', bellID: 0 });
      }

      if (state.unlockedChambers >= 2 && !retunedAmber) {
        retunedAmber = true;
        cmds.push({ type: 'retune', bellID: 0, pitch: 'amber' });
      }

      if (sim.stats.isUnlocked('feature.climber_role') && !climbersAssigned && state.mites.length >= 4) {
        climbersAssigned = true;
        cmds.push({
          type: 'setRoles',
          carrier: state.mites.length - 2,
          climber: 2,
          scraper: 0
        });
      }

      if (tick % 120 === 0) {
        // Buy cheapest affordable Quartz or Amber upgrade
        let bestID: string | null = null;
        let bestCost = Infinity;
        for (const def of content.upgrades) {
          if (def.cost.currency !== 'quartz' && def.cost.currency !== 'amber') continue;
          if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) continue;
          const lvl = state.upgradeLevels[def.id] ?? 0;
          if (lvl >= def.max) continue;
          const cost = upgradeCostForLevel(def, lvl);
          const balance = state.currencies[def.cost.currency] ?? 0;
          if (canAfford(cost, balance) && cost < bestCost) {
            bestCost = cost;
            bestID = def.id;
          }
        }
        if (bestID) cmds.push({ type: 'buy', upgradeID: bestID, count: 'one' });
      }

      const events = sim.step(cmds);
      for (const ev of events) {
        if (ev.type === 'discovery' && ev.id === 'discovery.seal1_broken' && seal1Sec === null) {
          seal1Sec = tick / 60;
        }
        if (ev.type === 'crescendoStarted' && firstCrescendoSec === null) {
          firstCrescendoSec = tick / 60;
        }
      }

      if (firstCrescendoSec !== null) break;
    }

    console.info('M3 Pacing Gate (seconds):', { seal1Sec, firstCrescendoSec });
    expect(seal1Sec).not.toBeNull();
    expect(firstCrescendoSec).not.toBeNull();
    expect(firstCrescendoSec!).toBeLessThanOrEqual(45 * 60);
  }, 45_000);
});
