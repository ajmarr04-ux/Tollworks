import { createDefaultForgeState } from '../core/forgeSystem';
import { createDefaultLoomState } from '../core/loomSystem';
import { createZeroBasePitchRecord } from '../core/recastSystem';
import type { GameState } from '../core/types';
import { CURRENT_SCHEMA_VERSION } from '../core/types';

const SAVE_KEY = 'tollworks.save.v1';
const BACKUP_KEYS = [
  'tollworks.save.v1.backup1',
  'tollworks.save.v1.backup2',
  'tollworks.save.v1.backup3',
  'tollworks.save.v1.backup'
];
const SETTINGS_KEY = 'tollworks.settings.v1';

export interface SaveEnvelope {
  savedAtMs: number;
  state: GameState;
}

export interface UserSettings {
  scientificNotation: boolean;
  reduceMotion: boolean;
}

export function migrateGameState(raw: Partial<GameState>): GameState | null {
  if (!raw || typeof raw.schemaVersion !== 'number') return null;
  if (raw.schemaVersion < 1 || raw.schemaVersion > CURRENT_SCHEMA_VERSION) return null;

  const state = structuredClone(raw) as GameState;

  // v1 -> v2: add sealStages map (Seal 1 crystal is seeded by Simulation constructor if absent)
  if (state.schemaVersion === 1) {
    if (!state.sealStages || typeof state.sealStages !== 'object') {
      state.sealStages = {};
    }
    state.schemaVersion = 2;
  }

  // v2 -> v3: add M3 Chambers 2-3 state (Tuning, Crescendo, Prism Walls, Ledges, Climbers, Pylons)
  if (state.schemaVersion === 2) {
    if (typeof state.retuneDullRemaining !== 'number') state.retuneDullRemaining = 0;
    if (typeof state.crescendoHoldTimer !== 'number') state.crescendoHoldTimer = 0;
    if (typeof state.crescendoRemaining !== 'number') state.crescendoRemaining = 0;
    if (typeof state.crescendoCooldownRemaining !== 'number') state.crescendoCooldownRemaining = 0;
    if (!state.prismWalls) state.prismWalls = { left: false, right: false };
    if (!state.ledgePiles) state.ledgePiles = {};
    if (!state.miteRoleTargets) state.miteRoleTargets = { climber: 0, scraper: 0 };
    if (!Array.isArray(state.pylons)) state.pylons = [];
    if (Array.isArray(state.mites)) {
      for (const m of state.mites) {
        if (typeof m.y !== 'number') m.y = 0;
        if (m.targetLedgeID === undefined) m.targetLedgeID = null;
      }
    }
    if (state.striker) {
      if (typeof state.striker.offbeatOffset !== 'number') state.striker.offbeatOffset = 0.5;
      if (typeof state.striker.offbeatFiredThisCycle !== 'boolean') {
        state.striker.offbeatFiredThisCycle = false;
      }
    }
    state.schemaVersion = 3;
  }

  // v3 -> v4: add M4 Chambers 4-5 state (Damper Moss, Scrapers, Hollow charge, Forge, Secondary Bells, Peal Loom)
  if (state.schemaVersion === 3) {
    if (!Array.isArray(state.mossSegments)) state.mossSegments = [];
    if (typeof state.mossSeeded !== 'boolean') state.mossSeeded = false;
    if (typeof state.mossSpreadTimer !== 'number') state.mossSpreadTimer = 0;
    if (!state.forge) state.forge = createDefaultForgeState();
    if (!Array.isArray(state.secondaryBells)) state.secondaryBells = [];
    if (!state.loom) state.loom = createDefaultLoomState();
    if (!Array.isArray(state.pendingBellEchoes)) state.pendingBellEchoes = [];
    if (Array.isArray(state.crystals)) {
      for (const c of state.crystals) {
        if (typeof c.charge !== 'number') c.charge = 0;
      }
    }
    if (Array.isArray(state.mites)) {
      for (const m of state.mites) {
        if (m.targetMossKey === undefined) m.targetMossKey = null;
        if (typeof m.scrapeProgress !== 'number') m.scrapeProgress = 0;
      }
    }
    state.schemaVersion = 4;
  }

  // v4 -> v5: add M5 Ending, Lid, Font/Recast, Timbre perks, and Offline progress state
  if (state.schemaVersion === 4) {
    if (!state.runLifetimeCurrencies) {
      state.runLifetimeCurrencies = { ...state.lifetimeCurrencies };
    }
    if (!state.timbrePerks) state.timbrePerks = {};
    if (typeof state.lidBroken !== 'boolean') state.lidBroken = false;
    if (typeof state.recastCount !== 'number') state.recastCount = 0;
    if (!Array.isArray(state.activeVariants)) state.activeVariants = [];
    if (!Array.isArray(state.savedPylonLayout)) state.savedPylonLayout = [];
    if (!state.idleRatesByPitch) state.idleRatesByPitch = createZeroBasePitchRecord();
    if (!state.stats) {
      state.stats = {
        totalLidBreaks: state.lidBroken ? 1 : 0,
        fastestLidBreakSec: null,
        runElapsedSec: (state.tick ?? 0) / 60
      };
    }
    state.schemaVersion = 5;
  }

  return state;
}

export class SaveManager {
  static save(state: GameState): void {
    try {
      // Rotate 3 backups: backup2 -> backup3, backup1 -> backup2, current -> backup1
      const b2 = localStorage.getItem(BACKUP_KEYS[1]);
      if (b2) localStorage.setItem(BACKUP_KEYS[2], b2);
      const b1 = localStorage.getItem(BACKUP_KEYS[0]);
      if (b1) localStorage.setItem(BACKUP_KEYS[1], b1);
      const previous = localStorage.getItem(SAVE_KEY);
      if (previous) localStorage.setItem(BACKUP_KEYS[0], previous);

      const envelope: SaveEnvelope = {
        savedAtMs: Date.now(),
        state
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(envelope));
    } catch {
      // Storage quota or private mode; ignore softly
    }
  }

  static load(): SaveEnvelope | null {
    for (const key of [SAVE_KEY, ...BACKUP_KEYS]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<SaveEnvelope>;
        if (parsed && parsed.state) {
          const migrated = migrateGameState(parsed.state);
          if (migrated) {
            return {
              savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
              state: migrated
            };
          }
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  static clear(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
      for (const key of BACKUP_KEYS) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore
    }
  }

  static exportBase64(state: GameState): string {
    const envelope: SaveEnvelope = { savedAtMs: Date.now(), state };
    const json = JSON.stringify(envelope);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  static importBase64(code: string): GameState | null {
    try {
      const trimmed = code.trim();
      const binary = atob(trimmed);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const json = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(json) as Partial<SaveEnvelope>;
      if (parsed && parsed.state) {
        return migrateGameState(parsed.state);
      }
      return null;
    } catch {
      return null;
    }
  }

  static loadSettings(): UserSettings {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { scientificNotation: false, reduceMotion: prefersReduced };
      const parsed = JSON.parse(raw) as Partial<UserSettings>;
      return {
        scientificNotation: Boolean(parsed.scientificNotation),
        reduceMotion:
          typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : prefersReduced
      };
    } catch {
      return { scientificNotation: false, reduceMotion: prefersReduced };
    }
  }

  static saveSettings(settings: UserSettings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore
    }
  }
}
