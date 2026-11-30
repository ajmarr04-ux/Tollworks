import type { GameEvent } from '../core/types';

/**
 * Progressive Web Haptics engine implementing Spec Section 8 patterns via navigator.vibrate.
 * Throttled to 30 events/sec, respects user setting, and degrades silently on platforms
 * without the Vibration API (e.g. iOS Safari).
 */
export class WebHaptics {
  private static readonly MIN_INTERVAL_MS = 1000 / 30; // 30 events/sec cap
  private enabled = true;
  private strikerBeatEnabled = false;
  private lastEventMs = -Infinity;

  get isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  set isEnabled(value: boolean) {
    this.enabled = value;
  }

  setStrikerBeatEnabled(value: boolean): void {
    this.strikerBeatEnabled = value;
  }

  playStrike(amplitude: number, isTrueStrike: boolean): void {
    const dur = Math.round(Math.min(Math.max(10 + 4 * Math.log10(Math.max(amplitude, 1)), 10), 26));
    if (isTrueStrike) {
      this.trigger([dur, 40, Math.min(dur + 8, 32)]);
    } else {
      this.trigger(dur);
    }
  }

  handleEvent(event: GameEvent): void {
    if (!this.enabled) return;

    switch (event.type) {
      case 'trueStrike':
        this.trigger([16, 40, 24]);
        break;
      case 'beat':
        if (this.strikerBeatEnabled) {
          this.trigger(8);
        }
        break;
      case 'crystalFractured':
        if (event.k >= 3) {
          this.trigger(Math.min(14 + (event.k - 3) * 4, 28));
        }
        break;
      case 'sealStage':
        this.trigger(event.stage >= 5 ? [40, 30, 120] : 90);
        break;
      case 'crescendoStarted':
        this.trigger([30, 30, 45, 30, 60]);
        break;
      case 'lidBroken':
        this.trigger([50, 40, 80, 40, 140]);
        break;
      default:
        break;
    }
  }

  private trigger(pattern: number | number[]): void {
    if (!this.enabled || !this.isSupported) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastEventMs < WebHaptics.MIN_INTERVAL_MS) return;
    this.lastEventMs = now;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore browser permission/gesture rejections softly
    }
  }
}
