import type { GameState } from '../core/types';

const SAVE_KEY = 'tollworks.save.v1';
const BACKUP_KEY = 'tollworks.save.v1.backup';

export interface SaveEnvelope {
  savedAtMs: number;
  state: GameState;
}

export class SaveManager {
  static save(state: GameState): void {
    try {
      const previous = localStorage.getItem(SAVE_KEY);
      if (previous) {
        localStorage.setItem(BACKUP_KEY, previous);
      }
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
    for (const key of [SAVE_KEY, BACKUP_KEY]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<SaveEnvelope>;
        if (parsed && parsed.state && typeof parsed.state.schemaVersion === 'number') {
          return {
            savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
            state: parsed.state
          };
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
      localStorage.removeItem(BACKUP_KEY);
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
      if (parsed && parsed.state && typeof parsed.state.schemaVersion === 'number') {
        return parsed.state;
      }
      return null;
    } catch {
      return null;
    }
  }
}
