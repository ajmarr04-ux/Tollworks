import type { StatSheet } from './statSheet';
import { effectiveStrikerInterval } from './strikerSystem';
import type {
  ContentDB,
  GameEvent,
  GameState,
  LoomCell,
  LoomState,
  PealPatternData
} from './types';

export const LOOM_STEPS = 8;
export const LOOM_CUSTOM_SLOTS = 3;

function rowFromMask(mask: number[], accentSteps: number[] = []): LoomCell[] {
  const accentSet = new Set(accentSteps);
  const cells: LoomCell[] = [];
  for (let i = 0; i < LOOM_STEPS; i++) {
    const active = Boolean(mask[i]);
    cells.push({ active, accent: active && accentSet.has(i) });
  }
  return cells;
}

export const PEAL_PRESETS: readonly PealPatternData[] = [
  {
    name: 'Unison Toll',
    rows: {
      0: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0], [0]),
      1: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0]),
      2: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0]),
      3: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0]),
      4: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0])
    }
  },
  {
    name: 'Triplet Convergence',
    rows: {
      0: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0], [0, 4]),
      1: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0]),
      2: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0]),
      3: rowFromMask([0, 1, 0, 0, 0, 1, 0, 0]),
      4: rowFromMask([0, 1, 0, 0, 0, 1, 0, 0])
    }
  },
  {
    name: 'Full Carillon',
    rows: {
      0: rowFromMask([1, 0, 1, 0, 1, 0, 1, 0], [0, 4]),
      1: rowFromMask([1, 0, 0, 1, 1, 0, 0, 1]),
      2: rowFromMask([1, 0, 0, 1, 1, 0, 0, 1]),
      3: rowFromMask([1, 0, 1, 0, 1, 0, 1, 0]),
      4: rowFromMask([1, 0, 1, 0, 1, 0, 1, 0])
    }
  },
  {
    name: 'Cascading Peal',
    rows: {
      0: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0], [0]),
      1: rowFromMask([0, 1, 0, 0, 0, 1, 0, 0]),
      2: rowFromMask([0, 0, 1, 0, 0, 0, 1, 0]),
      3: rowFromMask([0, 0, 0, 1, 0, 0, 0, 1]),
      4: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0])
    }
  },
  {
    name: 'Syncopated Call',
    rows: {
      0: rowFromMask([1, 0, 0, 0, 1, 0, 0, 0], [0]),
      1: rowFromMask([0, 0, 1, 0, 0, 0, 1, 0]),
      2: rowFromMask([0, 0, 1, 1, 0, 0, 1, 1]),
      3: rowFromMask([0, 0, 0, 1, 0, 0, 0, 1]),
      4: rowFromMask([0, 0, 1, 0, 0, 0, 1, 0])
    }
  }
];

export function clonePealPattern(pattern: PealPatternData): PealPatternData {
  const rows: Record<number, LoomCell[]> = {};
  for (let bellID = 0; bellID <= 4; bellID++) {
    const src = pattern.rows[bellID];
    const row: LoomCell[] = [];
    for (let s = 0; s < LOOM_STEPS; s++) {
      const c = src?.[s];
      row.push({ active: Boolean(c?.active), accent: Boolean(c?.active && c?.accent) });
    }
    rows[bellID] = row;
  }
  return { name: pattern.name || 'Custom Peal', rows };
}

export function createDefaultLoomState(): LoomState {
  return {
    enabled: true,
    currentStep: 0,
    stepTimer: 0,
    activePresetIndex: 0,
    pattern: clonePealPattern(PEAL_PRESETS[0]),
    customSlots: [null, null, null]
  };
}

export function toggleLoomCell(
  state: GameState,
  stats: StatSheet,
  bellID: number,
  step: number,
  accentOnly = false
): void {
  if (bellID < 0 || bellID > 4 || step < 0 || step >= LOOM_STEPS) return;
  if (!state.loom.pattern.rows[bellID]) {
    state.loom.pattern.rows[bellID] = rowFromMask([]);
  }
  const cell = state.loom.pattern.rows[bellID][step];
  if (!cell) return;

  if (accentOnly) {
    if (!stats.isUnlocked('feature.loom_accent')) return;
    if (!cell.active) {
      cell.active = true;
      cell.accent = true;
    } else {
      cell.accent = !cell.accent;
    }
  } else {
    cell.active = !cell.active;
    if (!cell.active) cell.accent = false;
  }
  state.loom.activePresetIndex = null;
}

export function loadPealPreset(state: GameState, presetIndex: number): void {
  const preset = PEAL_PRESETS[presetIndex];
  if (!preset) return;
  state.loom.pattern = clonePealPattern(preset);
  state.loom.activePresetIndex = presetIndex;
}

export function savePealSlot(state: GameState, slotIndex: number): void {
  if (slotIndex < 0 || slotIndex >= LOOM_CUSTOM_SLOTS) return;
  const copy = clonePealPattern(state.loom.pattern);
  copy.name = `Custom ${slotIndex + 1}`;
  state.loom.customSlots[slotIndex] = copy;
}

export function loadPealSlot(state: GameState, slotIndex: number): void {
  if (slotIndex < 0 || slotIndex >= LOOM_CUSTOM_SLOTS) return;
  const saved = state.loom.customSlots[slotIndex];
  if (!saved) return;
  state.loom.pattern = clonePealPattern(saved);
  state.loom.activePresetIndex = null;
}

export interface LoomStrikeInstruction {
  bellID: number;
  amplitudeMultiplier: number;
}

/**
 * Steps the 8-step Peal Loom sequencer when unlocked & enabled (Spec Section 5.9).
 * Each step lasts Striker interval / 4, so 8 steps span 2 beats.
 * Steps 0 and 4 align with Striker beats so True Strike timing remains active on the Great Bell row.
 */
export function tickPealLoom(
  state: GameState,
  stats: StatSheet,
  content: ContentDB,
  dt: number,
  events: GameEvent[]
): LoomStrikeInstruction[] {
  const strikes: LoomStrikeInstruction[] = [];
  if (!stats.isUnlocked('feature.peal_loom') || !state.loom.enabled) {
    return strikes;
  }

  state.striker.timeSinceLastTouch += dt;
  const interval = Math.max(effectiveStrikerInterval(state, stats, content.constants), 0.1);
  const stepsPerBeat = content.constants.loom.stepsPerBeat;
  const stepDuration = interval / stepsPerBeat;

  state.striker.timeSinceLastBeat = Math.min(state.striker.timeSinceLastBeat + dt, 1000);
  state.loom.stepTimer -= dt;

  // Keep striker.beatTimer synced to the next downbeat (step 0 or 4) so True Strike & beat ring work seamlessly
  const stepsUntilBeat =
    (stepsPerBeat - (state.loom.currentStep % stepsPerBeat)) % stepsPerBeat;
  state.striker.beatTimer = Math.max(
    0,
    Math.max(0, state.loom.stepTimer) + Math.max(0, stepsUntilBeat - 1) * stepDuration
  );

  if (state.loom.stepTimer > 1e-9) {
    return strikes;
  }

  const firedStep = state.loom.currentStep;
  state.loom.currentStep = (firedStep + 1) % LOOM_STEPS;
  state.loom.stepTimer = stepDuration;

  const isBeatStep = firedStep % stepsPerBeat === 0;
  let greatBellBeatConsumed = false;
  if (isBeatStep) {
    state.striker.timeSinceLastBeat = 0;
    state.striker.beatTimer = interval;
    events.push({ type: 'beat' });
    if (state.striker.beatConsumed) {
      state.striker.beatConsumed = false;
      greatBellBeatConsumed = true;
    }
  }

  const accentUnlocked = stats.isUnlocked('feature.loom_accent');
  const accentMult = content.constants.loom.accentAmplitudeMultiplier;
  const accentHumCost = content.constants.loom.accentHumCost;

  // Check Great Bell (0) and any cast Secondary Bells (1..4)
  const bellIDs = [0, ...state.secondaryBells.map((b) => b.id)];
  for (const bellID of bellIDs) {
    const cell = state.loom.pattern.rows[bellID]?.[firedStep];
    if (!cell?.active) continue;
    if (bellID === 0 && greatBellBeatConsumed) continue;

    let ampMult = 1.0;
    if (cell.accent && accentUnlocked && state.humLevel >= accentHumCost - 1e-9) {
      state.humLevel = Math.max(0, state.humLevel - accentHumCost);
      ampMult = accentMult;
    }
    strikes.push({ bellID, amplitudeMultiplier: ampMult });
  }

  return strikes;
}
