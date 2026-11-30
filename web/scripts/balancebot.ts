import { loadContentDB } from '../src/core/content';
import { createInitialGameState, Simulation } from '../src/core/simulation';
import { canTriggerHoldToRingTrueStrike } from '../src/core/strikerSystem';
import type { PlayerCommand } from '../src/core/types';
import { canAfford, upgradeCostForLevel } from '../src/core/types';

type PolicyName = 'idle' | 'casual' | 'active';

interface PolicyResult {
  policy: PolicyName;
  milestones: Record<string, number>;
  seal1BrokenSec: number | null;
  lifetimeQ: number;
  maxActiveWaves: number;
}

const content = loadContentDB();
const MAX_SECONDS = 30 * 60; // 30 simulated minutes per policy

function runPolicy(policy: PolicyName): PolicyResult {
  const sim = new Simulation(content, createInitialGameState(content, 1337n));
  const milestones: Record<string, number> = {};
  let seal1BrokenSec: number | null = null;
  let maxActiveWaves = 0;

  const c1Upgrades = content.upgrades.filter((u) => u.cost.currency === 'quartz');
  const structuralPriority = [
    'striker.build',
    'polish.walls',
    'bell.floor_tremor',
    'bell.sympathetic_stone'
  ];

  const checkIntervalTicks = policy === 'idle' ? 360 : policy === 'casual' ? 180 : 90;

  for (let tick = 0; tick < MAX_SECONDS * 60; tick++) {
    const cmds: PlayerCommand[] = [];
    const state = sim.snapshot;
    const strikerBuilt = sim.stats.isUnlocked('feature.striker');

    if (!strikerBuilt) {
      // Pre-striker manual tapping cadence by policy
      const tapEvery = policy === 'idle' ? 90 : policy === 'casual' ? 48 : 30;
      if (tick % tapEvery === 0) {
        cmds.push({ type: 'strike', bellID: 0 });
      }
    } else if (policy === 'active') {
      // Active player hits True Strikes reliably (mirrors Hold-to-ring / skilled play)
      if (canTriggerHoldToRingTrueStrike(state, sim.stats)) {
        cmds.push({ type: 'strike', bellID: 0 });
      }
    } else if (policy === 'casual') {
      // Casual player hits ~35% of True Strikes
      if (canTriggerHoldToRingTrueStrike(state, sim.stats) && tick % 3 === 0) {
        cmds.push({ type: 'strike', bellID: 0 });
      }
    }
    // Idle policy relies solely on the Striker Arm once built

    if (tick % checkIntervalTicks === 0) {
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
        for (const def of c1Upgrades) {
          if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) continue;
          const lvl = state.upgradeLevels[def.id] ?? 0;
          if (lvl >= def.max) continue;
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
    if (sim.activeWaves.length > maxActiveWaves) {
      maxActiveWaves = sim.activeWaves.length;
    }

    for (const ev of events) {
      if (ev.type === 'discovery' && !(ev.id in milestones)) {
        milestones[ev.id] = tick / 60;
      }
      if (ev.type === 'sealStage' && ev.chamber === 1 && ev.stage === 5) {
        seal1BrokenSec = tick / 60;
      }
    }

    if (!Number.isFinite(sim.snapshot.currencies.quartz) || sim.snapshot.currencies.quartz < 0) {
      throw new Error(`Safety invariant violated in policy=${policy} at tick=${tick}`);
    }

    if (seal1BrokenSec !== null) break;
  }

  return {
    policy,
    milestones,
    seal1BrokenSec,
    lifetimeQ: Math.round(sim.snapshot.lifetimeCurrencies.quartz),
    maxActiveWaves
  };
}

function fmt(sec: number | undefined | null): string {
  return typeof sec === 'number' ? sec.toFixed(1) : '';
}

const results: PolicyResult[] = [runPolicy('idle'), runPolicy('casual'), runPolicy('active')];

console.log(
  'policy,mite_burrow_s,striker_arm_s,polishing_rig_s,first_interference_s,seal1_broken_s,lifetime_q,max_waves'
);
for (const r of results) {
  console.log(
    [
      r.policy,
      fmt(r.milestones['discovery.mite_burrow']),
      fmt(r.milestones['discovery.striker_arm']),
      fmt(r.milestones['discovery.polishing_rig']),
      fmt(r.milestones['discovery.first_interference']),
      fmt(r.seal1BrokenSec),
      String(r.lifetimeQ),
      String(r.maxActiveWaves)
    ].join(',')
  );
}

const idleSeal = results[0].seal1BrokenSec;
const activeSeal = results[2].seal1BrokenSec;
if (idleSeal && activeSeal) {
  const speedup = idleSeal / activeSeal;
  console.error(
    `[balancebot] Active vs Idle Seal 1 speedup: ${speedup.toFixed(2)}x (idle=${idleSeal.toFixed(1)}s, active=${activeSeal.toFixed(1)}s)`
  );
  if (speedup <= 1.0 || speedup > 4.0) {
    console.error(`[balancebot] WARNING: speedup ${speedup.toFixed(2)}x outside (1.0x, 4.0x] band`);
  }
}
