import {
  DISCOVERY_CAPTIONS,
  M5_STRUCTURES,
  TOUCHES_LABELS,
  UPGRADE_DISPLAY
} from '../core/content';
import { LOOM_CUSTOM_SLOTS, LOOM_STEPS, PEAL_PRESETS } from '../core/loomSystem';
import { formatNumber } from '../core/numberFormat';
import type { Simulation } from '../core/simulation';
import { StatSheet } from '../core/statSheet';
import type {
  BasePitch,
  BuyCount,
  OfflineProgressReport,
  Pitch,
  RecastVariant,
  UpgradeDef
} from '../core/types';
import {
  canAfford,
  PITCH_ORDER,
  RECAST_VARIANTS,
  upgradeCostForLevel,
  upgradeCurrencyForLevel,
  upgradeSecondaryCostForLevel,
  waveRadius
} from '../core/types';
import type { UserSettings } from '../persistence/SaveManager';
import { SaveManager } from '../persistence/SaveManager';
import { STRINGS } from './strings';

const STRUCTURE_ICONS: Record<string, string> = {
  great_bell:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>',
  mite_burrow:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="5"></circle><path d="M9 9 7 5"></path><path d="M15 9l2-4"></path><path d="M5 18h14"></path></svg>',
  striker_arm:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 16 14"></polyline></svg>',
  polishing_rig:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16"></path><path d="M20 4v16"></path><path d="M9 12h6"></path><path d="M12 9l3 3-3 3"></path></svg>',
  tuning_hall:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v7a4 4 0 0 0 8 0V3"></path><path d="M12 14v7"></path></svg>',
  listening_post:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M6.3 6.3a8 8 0 0 0 0 11.4"></path><path d="M17.7 6.3a8 8 0 0 1 0 11.4"></path></svg>',
  pylon_workshop:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 20 12 12 22 4 12 12 2"></polygon><circle cx="12" cy="12" r="2"></circle></svg>',
  scraper_den:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 20 4"></path><path d="M15 4h5v5"></path><path d="M4 15v5h5"></path></svg>',
  forge:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18l-2 7H5l-2-7z"></path><path d="M7 17v3h10v-3"></path><path d="M12 3c1.5 2 2 3.5 0 5-2-1.5-1.5-3 0-5z"></path></svg>',
  font:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v6"></path><path d="M5 10h14a7 7 0 0 1-14 0z"></path><path d="M8 21h8"></path><path d="M12 17v4"></path></svg>'
};

const VARIANT_LABELS: Record<RecastVariant, string> = {
  inverted_gravity: 'Inverted Gravity',
  wandering_moss: 'Wandering Moss',
  mirrored_walls: 'Mirrored Walls'
};

const CURRENCY_SHORT: Record<string, string> = {
  quartz: 'Q',
  amber: 'Am',
  cobalt: 'Co',
  verdigris: 'Vg',
  violet: 'Vi',
  lichen: 'Li',
  alloy: 'Al',
  timbre: 'Ti'
};

const PITCH_LABEL: Record<Pitch, string> = {
  quartz: 'Quartz (C)',
  amber: 'Amber (D)',
  cobalt: 'Cobalt (E)',
  verdigris: 'Verdigris (G)',
  violet: 'Violet (A)',
  sky: 'Sky (∞)'
};

const PITCH_HEX: Record<Pitch, string> = {
  quartz: '#EDEFF5',
  amber: '#F2A93B',
  cobalt: '#3E6BF2',
  verdigris: '#3FBF9A',
  violet: '#A46BF2',
  sky: '#9EE4FF'
};

export interface HUDCallbacks {
  onBuyUpgrade: (upgradeID: string, count: BuyCount) => void;
  onRetuneBell: (bellID: number, pitch: Pitch) => void;
  onSetMiteRoles: (climbers: number, scrapers: number) => void;
  onTogglePrismWall: (side: 'left' | 'right') => void;
  onSetStrikerOffset: (offset: number) => void;
  onConfigurePylon: (id: number, delay?: number, pitch?: Pitch | null) => void;
  onFocusWorldY: (y: number) => void;
  onFocusPylon: (id: number) => void;
  onSetSmeltRecipe: (pitchA: BasePitch, pitchB: BasePitch) => void;
  onQueueSmelt: (count: BuyCount) => void;
  onSetAutoSmelt: (enabled: boolean) => void;
  onToggleLoomCell: (bellID: number, step: number, accentOnly?: boolean) => void;
  onLoadPealPreset: (presetIndex: number) => void;
  onSavePealSlot: (slotIndex: number) => void;
  onLoadPealSlot: (slotIndex: number) => void;
  onToggleLoom: (enabled: boolean) => void;
  onRecast: (variant?: RecastVariant) => void;
  onHighlightSystem: (tag: string) => void;
  onToggleSound: () => boolean;
  onSettingsChanged: (settings: UserSettings) => void;
  onExportCode: () => string;
  onImportCode: (code: string) => boolean;
  onCopyDiagnostics: () => string;
  onOfflineCollect: () => void;
  onResetProgress: () => void;
}

export class HUDController {
  private readonly appShell = document.getElementById('app-shell') as HTMLElement;
  private readonly cavernSrSummary = document.getElementById('cavern-sr-summary') as HTMLElement;
  private readonly humBarTrack = document.getElementById('hum-bar-track') as HTMLElement;
  private readonly humBarFill = document.getElementById('hum-bar-fill') as HTMLElement;
  private readonly humLabel = document.getElementById('hum-label') as HTMLElement;

  private readonly currencyChip = document.getElementById('currency-chip') as HTMLElement;
  private readonly currencyRatesPopover = document.getElementById(
    'currency-rates-popover'
  ) as HTMLElement;
  private readonly quartzValue = document.getElementById('quartz-value') as HTMLElement;
  private readonly amberItem = document.getElementById('amber-item') as HTMLElement;
  private readonly amberValue = document.getElementById('amber-value') as HTMLElement;
  private readonly cobaltItem = document.getElementById('cobalt-item') as HTMLElement;
  private readonly cobaltValue = document.getElementById('cobalt-value') as HTMLElement;
  private readonly verdigrisItem = document.getElementById('verdigris-item') as HTMLElement;
  private readonly verdigrisValue = document.getElementById('verdigris-value') as HTMLElement;
  private readonly violetItem = document.getElementById('violet-item') as HTMLElement;
  private readonly violetValue = document.getElementById('violet-value') as HTMLElement;
  private readonly lichenItem = document.getElementById('lichen-item') as HTMLElement;
  private readonly lichenValue = document.getElementById('lichen-value') as HTMLElement;
  private readonly alloyItem = document.getElementById('alloy-item') as HTMLElement;
  private readonly alloyValue = document.getElementById('alloy-value') as HTMLElement;
  private readonly timbreItem = document.getElementById('timbre-item') as HTMLElement;
  private readonly timbreValue = document.getElementById('timbre-value') as HTMLElement;
  private readonly miteBadge = document.getElementById('mite-badge') as HTMLElement;
  private readonly captionBanner = document.getElementById('caption-banner') as HTMLElement;
  private readonly sliceCompleteBadge = document.getElementById(
    'slice-complete-badge'
  ) as HTMLElement;

  private readonly pylonPopover = document.getElementById('pylon-popover') as HTMLElement;
  private readonly pylonPopoverTitle = document.getElementById('pylon-popover-title') as HTMLElement;
  private readonly pylonPopoverBody = document.getElementById('pylon-popover-body') as HTMLElement;
  private readonly btnClosePylonPopover = document.getElementById(
    'btn-close-pylon-popover'
  ) as HTMLButtonElement;

  private readonly loomModal = document.getElementById('loom-modal') as HTMLElement;
  private readonly btnCloseLoom = document.getElementById('btn-close-loom') as HTMLButtonElement;
  private readonly toggleLoomEnabled = document.getElementById(
    'toggle-loom-enabled'
  ) as HTMLInputElement;
  private readonly loomPreviewCanvas = document.getElementById(
    'loom-preview-canvas'
  ) as HTMLCanvasElement;
  private readonly loomPresetsEl = document.getElementById('loom-presets') as HTMLElement;
  private readonly loomGridEl = document.getElementById('loom-grid') as HTMLElement;
  private readonly loomFooterEl = document.getElementById('loom-footer') as HTMLElement;

  private readonly endingModal = document.getElementById('ending-modal') as HTMLElement;
  private readonly endingStatsLine = document.getElementById('ending-stats-line') as HTMLElement;
  private readonly btnEndingContinue = document.getElementById(
    'btn-ending-continue'
  ) as HTMLButtonElement;

  private readonly offlineModal = document.getElementById('offline-modal') as HTMLElement;
  private readonly offlineSummary = document.getElementById('offline-summary') as HTMLElement;
  private readonly offlineEarningsList = document.getElementById(
    'offline-earnings-list'
  ) as HTMLElement;
  private readonly btnCloseOffline = document.getElementById(
    'btn-close-offline'
  ) as HTMLButtonElement;
  private readonly btnCollectOffline = document.getElementById(
    'btn-collect-offline'
  ) as HTMLButtonElement;

  private readonly structureDock = document.getElementById('structure-dock') as HTMLElement;
  private readonly dockStrip = document.getElementById('dock-strip') as HTMLElement;
  private readonly structureSheet = document.getElementById('structure-sheet') as HTMLElement;
  private readonly sheetTitle = document.getElementById('sheet-title') as HTMLElement;
  private readonly sheetControls = document.getElementById('sheet-controls') as HTMLElement;
  private readonly sheetCards = document.getElementById('sheet-cards') as HTMLElement;
  private readonly btnCloseSheet = document.getElementById('btn-close-sheet') as HTMLButtonElement;
  private readonly buyModeButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.buy-mode-btn')
  );

  private readonly btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
  private readonly iconSoundOn = document.getElementById('icon-sound-on') as HTMLElement;
  private readonly iconSoundOff = document.getElementById('icon-sound-off') as HTMLElement;
  private readonly btnSave = document.getElementById('btn-save') as HTMLButtonElement;
  private readonly saveModal = document.getElementById('save-modal') as HTMLElement;
  private readonly btnCloseModal = document.getElementById('btn-close-modal') as HTMLButtonElement;
  private readonly btnExport = document.getElementById('btn-export-save') as HTMLButtonElement;
  private readonly btnImport = document.getElementById('btn-import-save') as HTMLButtonElement;
  private readonly btnCopyDiagnostics = document.getElementById(
    'btn-copy-diagnostics'
  ) as HTMLButtonElement;
  private readonly btnReset = document.getElementById('btn-reset-save') as HTMLButtonElement;
  private readonly saveTextarea = document.getElementById('save-code-input') as HTMLTextAreaElement;
  private readonly saveStatus = document.getElementById('save-status') as HTMLElement;
  private readonly toggleScientific = document.getElementById(
    'toggle-scientific'
  ) as HTMLInputElement;
  private readonly toggleReduceMotion = document.getElementById(
    'toggle-reduce-motion'
  ) as HTMLInputElement;
  private readonly toggleHoldToRing = document.getElementById(
    'toggle-hold-to-ring'
  ) as HTMLInputElement;
  private readonly toggleHighContrast = document.getElementById(
    'toggle-high-contrast'
  ) as HTMLInputElement;
  private readonly toggleDamageNumbers = document.getElementById(
    'toggle-damage-numbers'
  ) as HTMLInputElement;
  private readonly toggleLeftHanded = document.getElementById(
    'toggle-left-handed'
  ) as HTMLInputElement;
  private readonly toggleLargeText = document.getElementById(
    'toggle-large-text'
  ) as HTMLInputElement;
  private readonly toggleBatterySaver = document.getElementById(
    'toggle-battery-saver'
  ) as HTMLInputElement;
  private readonly toggleStrikerTick = document.getElementById(
    'toggle-striker-tick'
  ) as HTMLInputElement;
  private readonly toggleHaptics = document.getElementById('toggle-haptics') as HTMLInputElement;

  private readonly dockButtons = new Map<string, HTMLButtonElement>();
  private openStructureID: string | null = null;
  private recastArmed = false;
  private selectedRecastVariant: RecastVariant | null = null;
  private onEndingContinueCallback: (() => void) | null = null;
  private renderedSheetStructure: string | null = null;
  private activePylonPopoverID: number | null = null;
  private loomOpen = false;
  private loomAccentPaintMode = false;
  private buyCount: BuyCount = 'one';
  private settings: UserSettings;
  private lastDiscoveryShown: string | null = null;
  private resetArmed = false;
  private holdTimer: number | null = null;
  private rateHoldTimer: number | null = null;
  private ratesVisible = false;
  private lastSrSummaryMs = -Infinity;

  constructor(private readonly callbacks: HUDCallbacks, initialSettings: UserSettings) {
    this.settings = { ...initialSettings };
    this.syncSettingsControls();
    this.applyShellAccessibilityClasses();

    this.btnCloseSheet.addEventListener('click', () => this.closeSheet());
    this.btnClosePylonPopover.addEventListener('click', () => this.closePylonPopover());
    this.btnCloseLoom.addEventListener('click', () => this.closeLoom());
    this.loomModal.addEventListener('click', (e) => {
      if (e.target === this.loomModal) this.closeLoom();
    });
    this.toggleLoomEnabled.addEventListener('change', () => {
      this.callbacks.onToggleLoom(this.toggleLoomEnabled.checked);
    });

    // Spec §9: long-press (or hover) on currency chip shows per-second shard rates
    this.currencyChip.addEventListener('pointerdown', () => {
      if (this.rateHoldTimer !== null) window.clearTimeout(this.rateHoldTimer);
      this.rateHoldTimer = window.setTimeout(() => {
        this.ratesVisible = true;
        this.currencyRatesPopover.classList.remove('hidden');
      }, 320);
    });
    const endCurrencyHold = () => {
      if (this.rateHoldTimer !== null) {
        window.clearTimeout(this.rateHoldTimer);
        this.rateHoldTimer = null;
      }
      if (this.ratesVisible) {
        this.ratesVisible = false;
        this.currencyRatesPopover.classList.add('hidden');
      }
    };
    this.currencyChip.addEventListener('pointerup', endCurrencyHold);
    this.currencyChip.addEventListener('pointercancel', endCurrencyHold);
    this.currencyChip.addEventListener('pointerleave', endCurrencyHold);
    this.currencyChip.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') {
        this.ratesVisible = true;
        this.currencyRatesPopover.classList.remove('hidden');
      }
    });

    for (const btn of this.buyModeButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.buyCount as BuyCount | undefined;
        if (!mode) return;
        this.buyCount = mode;
        for (const b of this.buyModeButtons) {
          b.classList.toggle('active', b === btn);
        }
      });
    }

    this.btnSound.addEventListener('click', () => {
      const enabled = this.callbacks.onToggleSound();
      this.settings.soundEnabled = enabled;
      SaveManager.saveSettings(this.settings);
      this.syncSoundIcon(enabled);
    });

    this.btnSave.addEventListener('click', () => {
      this.resetArmed = false;
      this.btnReset.textContent = STRINGS.settings.resetBtn;
      this.saveStatus.textContent = '';
      this.saveModal.classList.remove('hidden');
    });

    this.btnCloseModal.addEventListener('click', () => this.saveModal.classList.add('hidden'));
    this.saveModal.addEventListener('click', (e) => {
      if (e.target === this.saveModal) this.saveModal.classList.add('hidden');
    });

    const bindSetting = (el: HTMLInputElement, key: keyof UserSettings) => {
      el.addEventListener('change', () => {
        this.settings[key] = el.checked;
        SaveManager.saveSettings(this.settings);
        this.applyShellAccessibilityClasses();
        this.callbacks.onSettingsChanged({ ...this.settings });
      });
    };

    bindSetting(this.toggleScientific, 'scientificNotation');
    bindSetting(this.toggleReduceMotion, 'reduceMotion');
    bindSetting(this.toggleHoldToRing, 'holdToRing');
    bindSetting(this.toggleHighContrast, 'highContrastRings');
    bindSetting(this.toggleDamageNumbers, 'showDamageNumbers');
    bindSetting(this.toggleLeftHanded, 'leftHanded');
    bindSetting(this.toggleLargeText, 'largeText');
    bindSetting(this.toggleBatterySaver, 'batterySaver');
    bindSetting(this.toggleStrikerTick, 'strikerTickEnabled');
    bindSetting(this.toggleHaptics, 'hapticsEnabled');

    this.btnExport.addEventListener('click', async () => {
      const code = this.callbacks.onExportCode();
      this.saveTextarea.value = code;
      try {
        await navigator.clipboard.writeText(code);
        this.saveStatus.textContent = STRINGS.settings.statusExportCopied;
      } catch {
        this.saveTextarea.select();
        this.saveStatus.textContent = STRINGS.settings.statusExportManual;
      }
    });

    this.btnImport.addEventListener('click', () => {
      const ok = this.callbacks.onImportCode(this.saveTextarea.value);
      this.saveStatus.textContent = ok
        ? STRINGS.settings.statusImportOk
        : STRINGS.settings.statusImportInvalid;
    });

    this.btnCopyDiagnostics.addEventListener('click', async () => {
      const diag = this.callbacks.onCopyDiagnostics();
      this.saveTextarea.value = diag;
      try {
        await navigator.clipboard.writeText(diag);
        this.saveStatus.textContent = STRINGS.settings.statusDiagCopied;
      } catch {
        this.saveTextarea.select();
        this.saveStatus.textContent = STRINGS.settings.statusDiagManual;
      }
    });

    this.btnReset.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.btnReset.textContent = STRINGS.settings.resetConfirmBtn;
        return;
      }
      this.resetArmed = false;
      this.btnReset.textContent = STRINGS.settings.resetBtn;
      SaveManager.clear();
      this.closeSheet();
      this.closePylonPopover();
      this.callbacks.onResetProgress();
      this.lastDiscoveryShown = null;
      this.saveModal.classList.add('hidden');
    });

    this.structureSheet.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.pylonPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    this.btnEndingContinue.addEventListener('click', () => {
      this.endingModal.classList.add('hidden');
      const cb = this.onEndingContinueCallback;
      this.onEndingContinueCallback = null;
      if (cb) cb();
    });

    const closeOffline = () => {
      this.offlineModal.classList.add('hidden');
      this.callbacks.onOfflineCollect();
    };
    this.btnCloseOffline.addEventListener('click', closeOffline);
    this.btnCollectOffline.addEventListener('click', closeOffline);
  }

  private syncSettingsControls(): void {
    this.toggleScientific.checked = this.settings.scientificNotation;
    this.toggleReduceMotion.checked = this.settings.reduceMotion;
    this.toggleHoldToRing.checked = this.settings.holdToRing;
    this.toggleHighContrast.checked = this.settings.highContrastRings;
    this.toggleDamageNumbers.checked = this.settings.showDamageNumbers;
    this.toggleLeftHanded.checked = this.settings.leftHanded;
    this.toggleLargeText.checked = this.settings.largeText;
    this.toggleBatterySaver.checked = this.settings.batterySaver;
    this.toggleStrikerTick.checked = this.settings.strikerTickEnabled;
    this.toggleHaptics.checked = this.settings.hapticsEnabled;
    this.syncSoundIcon(this.settings.soundEnabled);
  }

  private syncSoundIcon(enabled: boolean): void {
    this.iconSoundOn.classList.toggle('hidden', !enabled);
    this.iconSoundOff.classList.toggle('hidden', enabled);
    this.btnSound.classList.toggle('muted', !enabled);
    this.btnSound.setAttribute('aria-pressed', String(!enabled));
  }

  private applyShellAccessibilityClasses(): void {
    this.appShell.classList.toggle('left-handed', this.settings.leftHanded);
    this.appShell.classList.toggle('large-text', this.settings.largeText);
    this.appShell.classList.toggle('reduce-motion', this.settings.reduceMotion);
  }

  get hasOpenModal(): boolean {
    return (
      !this.saveModal.classList.contains('hidden') ||
      !this.loomModal.classList.contains('hidden') ||
      !this.endingModal.classList.contains('hidden') ||
      !this.offlineModal.classList.contains('hidden')
    );
  }

  /** Closes the topmost open modal, popover, or structure sheet (used by Escape key). */
  closeActiveOverlay(): boolean {
    if (!this.saveModal.classList.contains('hidden')) {
      this.saveModal.classList.add('hidden');
      return true;
    }
    if (!this.loomModal.classList.contains('hidden')) {
      this.closeLoom();
      return true;
    }
    if (!this.offlineModal.classList.contains('hidden')) {
      this.offlineModal.classList.add('hidden');
      this.callbacks.onOfflineCollect();
      return true;
    }
    if (!this.endingModal.classList.contains('hidden')) {
      this.endingModal.classList.add('hidden');
      const cb = this.onEndingContinueCallback;
      this.onEndingContinueCallback = null;
      if (cb) cb();
      return true;
    }
    if (this.activePylonPopoverID !== null) {
      this.closePylonPopover();
      return true;
    }
    if (this.openStructureID !== null) {
      this.closeSheet();
      return true;
    }
    return false;
  }

  showEndingOverlay(sim: Simulation, onReturnToCavern: () => void): void {
    const elapsedSec = Math.max(0, Math.round(sim.snapshot.stats.runElapsedSec));
    const mins = Math.floor(elapsedSec / 60);
    const secs = elapsedSec % 60;
    this.endingStatsLine.textContent = STRINGS.ending.runStats(
      mins,
      secs,
      sim.snapshot.recastCount
    );
    this.onEndingContinueCallback = onReturnToCavern;
    this.endingModal.classList.remove('hidden');
  }

  showOfflineCard(report: OfflineProgressReport): void {
    if (report.totalShards <= 0) return;
    const sci = this.settings.scientificNotation;
    const mins = Math.floor(report.clampedSeconds / 60);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    const timeStr = hrs > 0 ? `${hrs}h ${remMins}m` : `${Math.max(1, remMins)}m`;
    const effPct = Math.round(report.efficiency * 100);
    this.offlineSummary.textContent = STRINGS.offline.summary(timeStr, effPct);
    this.offlineEarningsList.innerHTML = '';
    for (const pitch of PITCH_ORDER) {
      const amt = report.earnings[pitch] ?? 0;
      if (amt <= 0) continue;
      const row = document.createElement('div');
      row.className = 'offline-earning-row';
      row.innerHTML = `<span class="offline-pitch"><span class="curr-dot ${pitch}"></span>${PITCH_LABEL[pitch]}</span><strong>+${formatNumber(amt, sci)} ${CURRENCY_SHORT[pitch]}</strong>`;
      this.offlineEarningsList.appendChild(row);
    }
    this.offlineModal.classList.remove('hidden');
  }

  openStructure(structureID: string): void {
    if (this.openStructureID === structureID) {
      this.closeSheet();
      return;
    }
    this.openStructureID = structureID;
    this.renderedSheetStructure = null;
    this.recastArmed = false;
    const meta = M5_STRUCTURES.find((s) => s.id === structureID);
    this.sheetTitle.textContent = meta?.name ?? structureID;
    this.structureSheet.classList.remove('hidden');
  }

  closeSheet(): void {
    this.stopHoldRepeat();
    this.openStructureID = null;
    this.renderedSheetStructure = null;
    this.structureSheet.classList.add('hidden');
  }

  openLoom(sim: Simulation): void {
    this.loomOpen = true;
    this.loomModal.classList.remove('hidden');
    this.renderLoomModal(sim);
  }

  closeLoom(): void {
    this.loomOpen = false;
    this.loomModal.classList.add('hidden');
  }

  openPylonPopover(pylonID: number, sim: Simulation): void {
    this.activePylonPopoverID = pylonID;
    this.pylonPopover.classList.remove('hidden');
    this.renderPylonPopover(sim);
  }

  closePylonPopover(): void {
    this.activePylonPopoverID = null;
    this.pylonPopover.classList.add('hidden');
  }

  get selectedPylonID(): number | null {
    return this.activePylonPopoverID;
  }

  showDiscovery(discoveryID: string, sim: Simulation): void {
    if (discoveryID === this.lastDiscoveryShown) return;
    this.lastDiscoveryShown = discoveryID;
    const def = sim.content.discoveriesByID.get(discoveryID);
    if (def) {
      this.captionBanner.textContent = DISCOVERY_CAPTIONS[def.captionKey] ?? def.captionKey;
      if (!this.settings.reduceMotion) {
        this.captionBanner.classList.remove('pulse');
        void this.captionBanner.offsetWidth;
        this.captionBanner.classList.add('pulse');
      }
    }
  }

  update(sim: Simulation): void {
    const state = sim.snapshot;
    const sci = this.settings.scientificNotation;
    const hasStruck = state.unlockedDiscoveries.includes('discovery.first_strike');

    // Hum bar along top edge once Chamber 2 is unlocked
    const showHum = state.unlockedChambers >= 2;
    this.humBarTrack.classList.toggle('hidden', !showHum);
    if (showHum) {
      const inCrescendo = state.crescendoRemaining > 0;
      this.humBarTrack.classList.toggle('crescendo', inCrescendo);
      this.humBarFill.style.width = `${Math.round(state.humLevel * 100)}%`;
      if (inCrescendo) {
        this.humLabel.textContent = `CRESCENDO · ${state.crescendoRemaining.toFixed(1)}s`;
      } else if (state.crescendoHoldTimer > 0.1) {
        this.humLabel.textContent = `HUM 100% · ${(3 - state.crescendoHoldTimer).toFixed(1)}s`;
      } else if (state.crescendoCooldownRemaining > 0.5) {
        this.humLabel.textContent = `Hum ${Math.round(state.humLevel * 100)}% · Rest ${Math.ceil(state.crescendoCooldownRemaining)}s`;
      } else if (state.humLevel > 0.02) {
        this.humLabel.textContent = `Hum ${Math.round(state.humLevel * 100)}%`;
      } else {
        this.humLabel.textContent = '';
      }
    }

    this.currencyChip.classList.toggle('hidden', !hasStruck);
    this.sliceCompleteBadge.classList.toggle('hidden', !state.lidBroken);

    if (hasStruck) {
      this.quartzValue.textContent = formatNumber(state.currencies.quartz, sci);

      const showAmber = state.unlockedChambers >= 2 || state.lifetimeCurrencies.amber > 0;
      this.amberItem.classList.toggle('hidden', !showAmber);
      if (showAmber) this.amberValue.textContent = formatNumber(state.currencies.amber, sci);

      const showCobalt = state.unlockedChambers >= 3 || state.lifetimeCurrencies.cobalt > 0;
      this.cobaltItem.classList.toggle('hidden', !showCobalt);
      if (showCobalt) this.cobaltValue.textContent = formatNumber(state.currencies.cobalt, sci);

      const showVerdigris = state.unlockedChambers >= 4 || state.lifetimeCurrencies.verdigris > 0;
      this.verdigrisItem.classList.toggle('hidden', !showVerdigris);
      if (showVerdigris) {
        this.verdigrisValue.textContent = formatNumber(state.currencies.verdigris, sci);
      }

      const showViolet = state.unlockedChambers >= 5 || state.lifetimeCurrencies.violet > 0;
      this.violetItem.classList.toggle('hidden', !showViolet);
      if (showViolet) this.violetValue.textContent = formatNumber(state.currencies.violet, sci);

      const showLichen =
        state.unlockedDiscoveries.includes('discovery.first_moss') ||
        state.lifetimeCurrencies.lichen > 0;
      this.lichenItem.classList.toggle('hidden', !showLichen);
      if (showLichen) this.lichenValue.textContent = formatNumber(state.currencies.lichen, sci);

      const showAlloy =
        state.unlockedDiscoveries.includes('discovery.first_smelt') ||
        state.lifetimeCurrencies.alloy > 0;
      this.alloyItem.classList.toggle('hidden', !showAlloy);
      if (showAlloy) this.alloyValue.textContent = formatNumber(state.currencies.alloy, sci);

      const showTimbre =
        state.lidBroken || state.recastCount > 0 || (state.currencies.timbre ?? 0) > 0;
      this.timbreItem.classList.toggle('hidden', !showTimbre);
      if (showTimbre) this.timbreValue.textContent = formatNumber(state.currencies.timbre ?? 0, sci);

      if (state.mites.length > 0) {
        this.miteBadge.classList.remove('hidden');
        this.miteBadge.textContent = `· ${state.mites.length} ${state.mites.length === 1 ? 'Mite' : 'Mites'}`;
      } else {
        this.miteBadge.classList.add('hidden');
      }

      if (!this.lastDiscoveryShown) {
        const last = state.unlockedDiscoveries[state.unlockedDiscoveries.length - 1];
        if (last) this.showDiscovery(last, sim);
      }
    } else {
      this.captionBanner.textContent = 'Best with sound · Tap the bell';
    }

    // Update bottom Structure Dock
    let unlockedStructures = 0;
    for (const struct of M5_STRUCTURES) {
      const unlocked =
        struct.id === 'font'
          ? state.unlockedDiscoveries.includes(struct.unlockDiscovery) || state.recastCount > 0
          : state.unlockedDiscoveries.includes(struct.unlockDiscovery);
      let btn = this.dockButtons.get(struct.id);
      if (!unlocked) {
        if (btn) btn.classList.add('hidden');
        continue;
      }

      unlockedStructures += 1;
      if (!btn) {
        btn = this.createDockButton(struct.id, struct.shortName);
        this.dockButtons.set(struct.id, btn);
        this.dockStrip.appendChild(btn);
      }

      btn.classList.remove('hidden');
      btn.classList.toggle('active', this.openStructureID === struct.id);

      const affordableCount = this.countAffordableUpgrades(struct.id, sim);
      const badge = btn.querySelector('.dock-badge') as HTMLElement;
      badge.textContent = String(affordableCount);
      badge.classList.toggle('hidden', affordableCount === 0);
      btn.classList.toggle('has-affordable', affordableCount > 0);
    }

    this.structureDock.classList.toggle('hidden', unlockedStructures === 0);

    if (this.openStructureID) {
      this.updateSheet(this.openStructureID, sim, sci);
    }
    if (this.loomOpen) {
      this.renderLoomModal(sim);
    }
    if (this.activePylonPopoverID !== null) {
      if (!state.pylons.some((p) => p.id === this.activePylonPopoverID)) {
        this.closePylonPopover();
      }
    }

    if (this.ratesVisible && hasStruck) {
      this.updateCurrencyRatesPopover(sim, sci);
    }

    // Spec §9: VoiceOver / screen-reader summary refreshes every 5 seconds
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastSrSummaryMs >= 5000) {
      this.lastSrSummaryMs = nowMs;
      this.updateScreenReaderSummary(sim);
    }
  }

  private updateCurrencyRatesPopover(sim: Simulation, sci: boolean): void {
    const state = sim.snapshot;
    const stats = sim.listeningStats;
    const parts: string[] = [];
    for (let i = 0; i < PITCH_ORDER.length; i++) {
      const pitch = PITCH_ORDER[i];
      if (i >= state.unlockedChambers && state.lifetimeCurrencies[pitch] <= 0) continue;
      const rate = stats.shardsPerSecByPitch[pitch] ?? 0;
      parts.push(
        `<span class="rate-pill"><span class="curr-dot ${pitch}" aria-hidden="true"></span>${STRINGS.aria.ratePerSec(formatNumber(rate, sci))}</span>`
      );
    }
    this.currencyRatesPopover.innerHTML = parts.join('');
  }

  private updateScreenReaderSummary(sim: Simulation): void {
    const state = sim.snapshot;
    const humPct = Math.round(state.humLevel * 100);
    const chamberH = sim.content.constants.world.chamberHeight;
    const standing = state.crystals.filter((c) => c.hp > 0 && c.kind !== 'seal').length;

    let sealSummary: string;
    if (state.lidBroken) {
      sealSummary = STRINGS.aria.lidOpenSummary;
    } else if (state.unlockedChambers >= 6) {
      const remainingBands = state.crystals.filter(
        (c) => c.kind === 'seal' && c.hp > 0 && c.position.y >= 5 * chamberH
      ).length;
      sealSummary = STRINGS.aria.lidBandSummary(remainingBands);
    } else {
      const stage = state.sealStages[state.unlockedChambers] ?? 0;
      sealSummary = STRINGS.aria.sealStageSummary(state.unlockedChambers, stage);
    }

    this.cavernSrSummary.textContent = STRINGS.aria.cavernSummary(
      humPct,
      standing,
      sealSummary,
      state.crescendoRemaining > 0
    );
  }

  private countAffordableUpgrades(structureID: string, sim: Simulation): number {
    const state = sim.snapshot;
    let count = 0;
    for (const def of sim.content.upgrades) {
      if (def.structure !== structureID) continue;
      const isFont = def.structure === 'font';
      if (isFont) {
        if (!state.unlockedDiscoveries.includes(def.unlock) && state.recastCount === 0) continue;
      } else if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) {
        continue;
      }
      const level = (isFont ? state.timbrePerks[def.id] : state.upgradeLevels[def.id]) ?? 0;
      if (level >= def.max) continue;
      const cost = upgradeCostForLevel(def, level);
      const curr = upgradeCurrencyForLevel(def, level);
      const secondary = upgradeSecondaryCostForLevel(def, level);
      const primaryOK = canAfford(cost, state.currencies[curr] ?? 0);
      const secondaryOK =
        !secondary || canAfford(secondary.amount, state.currencies[secondary.currency] ?? 0);
      if (primaryOK && secondaryOK) {
        count += 1;
      }
    }
    return count;
  }

  private updateSheet(structureID: string, sim: Simulation, sci: boolean): void {
    const upgrades = sim.content.upgrades.filter((u) => u.structure === structureID);

    if (this.renderedSheetStructure !== structureID) {
      this.renderedSheetStructure = structureID;
      this.sheetCards.innerHTML = '';
      for (const def of upgrades) {
        this.sheetCards.appendChild(this.createUpgradeCardRow(def));
      }
    }

    this.renderSheetControls(structureID, sim, sci);

    const state = sim.snapshot;
    for (const def of upgrades) {
      const row = this.sheetCards.querySelector<HTMLElement>(`[data-upgrade-row="${def.id}"]`);
      if (!row) continue;

      const isFont = def.structure === 'font';
      const unlocked = isFont
        ? state.unlockedDiscoveries.includes(def.unlock) || state.recastCount > 0
        : !def.unlock || state.unlockedDiscoveries.includes(def.unlock);
      const meta = UPGRADE_DISPLAY[def.id];
      const titleEl = row.querySelector('.card-title') as HTMLElement;
      const lvlEl = row.querySelector('.card-lvl') as HTMLElement;
      const deltaEl = row.querySelector('.card-delta') as HTMLElement;
      const buyBtn = row.querySelector('.buy-btn') as HTMLButtonElement;
      const touchesRow = row.querySelector('.touches-row') as HTMLElement;

      if (!unlocked) {
        row.classList.add('locked');
        row.classList.remove('affordable');
        titleEl.textContent = meta?.lockedHint ?? 'Locked';
        lvlEl.textContent = 'Locked';
        deltaEl.textContent = 'Keep ringing to discover';
        buyBtn.textContent = 'Locked';
        buyBtn.disabled = true;
        buyBtn.classList.remove('affordable');
        touchesRow.classList.add('hidden');
        continue;
      }

      row.classList.remove('locked');
      touchesRow.classList.remove('hidden');

      const level = (isFont ? state.timbrePerks[def.id] : state.upgradeLevels[def.id]) ?? 0;
      const isMaxed = level >= def.max;
      titleEl.textContent = meta?.title ?? def.id;
      lvlEl.textContent = `${level}/${def.max}`;

      if (isMaxed) {
        deltaEl.textContent = meta ? meta.formatStat(sim.stats) : 'Maxed';
        buyBtn.textContent = 'MAX';
        buyBtn.disabled = true;
        buyBtn.classList.remove('affordable');
        row.classList.remove('affordable');
      } else {
        const currentText = meta ? meta.formatStat(sim.stats) : '';
        const nextStats = StatSheet.previewNextLevel(
          sim.content,
          state.upgradeLevels,
          def.id,
          state.timbrePerks
        );
        const nextText = meta ? meta.formatStat(nextStats) : '';
        deltaEl.textContent = currentText && nextText ? `${currentText} → ${nextText}` : '';

        const curr = upgradeCurrencyForLevel(def, level);
        const balance = state.currencies[curr] ?? 0;
        const secondary = upgradeSecondaryCostForLevel(def, level);
        const oneCost = upgradeCostForLevel(def, level);
        const primaryOK = canAfford(oneCost, balance);
        const secondaryOK =
          !secondary || canAfford(secondary.amount, state.currencies[secondary.currency] ?? 0);
        const affordable = primaryOK && secondaryOK;
        const currLabel = CURRENCY_SHORT[curr] ?? curr;

        if (secondary) {
          const secLabel = CURRENCY_SHORT[secondary.currency] ?? secondary.currency;
          buyBtn.textContent = `${formatNumber(oneCost, sci)} ${currLabel} + ${formatNumber(secondary.amount, sci)} ${secLabel}`;
        } else {
          const { totalCost, buyQty } = this.computeBatchCost(def, level, balance);
          const displayCost = buyQty > 1 ? totalCost : oneCost;
          const qtySuffix = buyQty > 1 ? ` (×${buyQty})` : '';
          buyBtn.textContent = `${formatNumber(displayCost, sci)} ${currLabel}${qtySuffix}`;
        }

        buyBtn.disabled = !affordable;
        buyBtn.classList.toggle('affordable', affordable);
        row.classList.toggle('affordable', affordable);
        buyBtn.setAttribute(
          'aria-label',
          STRINGS.aria.buyUpgradeLabel(titleEl.textContent ?? def.id, buyBtn.textContent ?? '')
        );
      }
    }
  }

  private renderSheetControls(structureID: string, sim: Simulation, sci: boolean): void {
    const state = sim.snapshot;
    this.sheetControls.innerHTML = '';
    this.sheetControls.classList.add('hidden');
    const maxPitches = Math.min(state.unlockedChambers, PITCH_ORDER.length);
    const skyUnlocked = sim.stats.isUnlocked('feature.sky_pitch');

    if (structureID === 'tuning_hall') {
      this.sheetControls.classList.remove('hidden');
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent =
        state.retuneDullRemaining > 0
          ? `Settling (${state.retuneDullRemaining.toFixed(1)}s)`
          : 'Great Bell Pitch';
      const group = document.createElement('div');
      group.className = 'ctrl-btn-group';
      const availablePitches: Pitch[] = PITCH_ORDER.slice(0, maxPitches);
      if (skyUnlocked) availablePitches.push('sky');
      for (const pitch of availablePitches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${state.greatBellPitch === pitch ? 'active' : ''}`;
        btn.textContent = PITCH_LABEL[pitch];
        btn.addEventListener('click', () => this.callbacks.onRetuneBell(0, pitch));
        group.appendChild(btn);
      }
      row.append(label, group);
      this.sheetControls.appendChild(row);
    } else if (structureID === 'font') {
      this.sheetControls.classList.remove('hidden');
      const pending = sim.pendingTimbre;
      const summary = document.createElement('div');
      summary.className = 'ctrl-row';
      const variantText =
        state.activeVariants.length > 0
          ? state.activeVariants.map((v) => VARIANT_LABELS[v]).join(' · ')
          : 'None yet';
      summary.innerHTML = `<span>Recasts: <strong>${state.recastCount}</strong> · Pending: <strong>+${formatNumber(pending, sci)} Ti</strong></span><span class="font-variants-tag">Variants: ${variantText}</span>`;
      this.sheetControls.appendChild(summary);

      const varRow = document.createElement('div');
      varRow.className = 'ctrl-row';
      const varLabel = document.createElement('span');
      varLabel.textContent = 'Next Variant';
      const varGroup = document.createElement('div');
      varGroup.className = 'ctrl-btn-group';
      for (const v of RECAST_VARIANTS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${this.selectedRecastVariant === v ? 'active' : ''}`;
        btn.textContent = VARIANT_LABELS[v];
        btn.addEventListener('click', () => {
          this.selectedRecastVariant = this.selectedRecastVariant === v ? null : v;
          this.recastArmed = false;
        });
        varGroup.appendChild(btn);
      }
      varRow.append(varLabel, varGroup);
      this.sheetControls.appendChild(varRow);

      const actionRow = document.createElement('div');
      actionRow.className = 'ctrl-row';
      const canRecast = state.lidBroken || state.recastCount > 0;
      const recastBtn = document.createElement('button');
      recastBtn.type = 'button';
      recastBtn.className = `action-btn ${this.recastArmed ? 'danger-armed' : ''}`;
      recastBtn.disabled = !canRecast;
      recastBtn.textContent = this.recastArmed
        ? `Tap again to Recast (+${formatNumber(pending, sci)} Ti)`
        : `Recast Cavern (+${formatNumber(pending, sci)} Ti)`;
      recastBtn.addEventListener('click', () => {
        if (!this.recastArmed) {
          this.recastArmed = true;
          return;
        }
        this.recastArmed = false;
        this.callbacks.onRecast(this.selectedRecastVariant ?? undefined);
      });
      actionRow.appendChild(recastBtn);
      this.sheetControls.appendChild(actionRow);
    } else if (structureID === 'listening_post') {
      this.sheetControls.classList.remove('hidden');
      const ls = sim.listeningStats;
      const grid = document.createElement('div');
      grid.className = 'stats-grid';

      const totalRate =
        ls.shardsPerSecByPitch.quartz +
        ls.shardsPerSecByPitch.amber +
        ls.shardsPerSecByPitch.cobalt +
        ls.shardsPerSecByPitch.verdigris +
        ls.shardsPerSecByPitch.violet;
      const tiles: Array<[string, string]> = [
        ['Shards / s', formatNumber(totalRate, sci)],
        ['Hum Yield', `×${(1 + state.humLevel * sim.stats.value('hum.max_yield_bonus')).toFixed(2)}`],
        ['Wave E / Th', `${Math.round(ls.waveEnergy)} / ${Math.round(ls.energyThreshold)}`],
        ['Hits ×1 / ×2', `${ls.kHistogram.k1} / ${ls.kHistogram.k2}`],
        ['Hits ×3 / ×4+', `${ls.kHistogram.k3} / ${ls.kHistogram.k4Plus}`],
        [
          'Top Crystal',
          ls.topCrystals[0]
            ? `#${ls.topCrystals[0].crystalID} (${formatNumber(ls.topCrystals[0].damage, sci)})`
            : '—'
        ]
      ];
      for (const [k, v] of tiles) {
        const tile = document.createElement('div');
        tile.className = 'stat-tile';
        tile.innerHTML = `<span class="stat-tile-label">${k}</span><span class="stat-tile-val">${v}</span>`;
        grid.appendChild(tile);
      }
      this.sheetControls.appendChild(grid);
    } else if (
      structureID === 'mite_burrow' &&
      (sim.stats.isUnlocked('feature.climber_role') || sim.stats.isUnlocked('feature.scraper_role'))
    ) {
      this.sheetControls.classList.remove('hidden');
      const total = state.mites.length;
      const climbers = state.mites.filter((m) => m.role === 'climber').length;
      const scrapers = state.mites.filter((m) => m.role === 'scraper').length;
      const carriers = Math.max(0, total - climbers - scrapers);

      if (sim.stats.isUnlocked('feature.climber_role')) {
        const row = document.createElement('div');
        row.className = 'ctrl-row';
        const label = document.createElement('span');
        label.textContent = `Carriers ${carriers} · Climbers ${climbers}`;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'ctrl-slider';
        slider.min = '0';
        slider.max = String(total);
        slider.value = String(climbers);
        slider.addEventListener('input', () => {
          const nextClimbers = Number(slider.value);
          const nextScrapers = Math.min(scrapers, Math.max(0, total - nextClimbers));
          this.callbacks.onSetMiteRoles(nextClimbers, nextScrapers);
        });
        row.append(label, slider);
        this.sheetControls.appendChild(row);
      }

      if (sim.stats.isUnlocked('feature.scraper_role')) {
        const row = document.createElement('div');
        row.className = 'ctrl-row';
        const label = document.createElement('span');
        label.textContent = `Scrapers ${scrapers} (Moss ${state.mossSegments.length})`;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'ctrl-slider';
        slider.min = '0';
        slider.max = String(Math.max(0, total - climbers));
        slider.value = String(scrapers);
        slider.addEventListener('input', () => {
          this.callbacks.onSetMiteRoles(climbers, Number(slider.value));
        });
        row.append(label, slider);
        this.sheetControls.appendChild(row);
      }
    } else if (structureID === 'scraper_den') {
      this.sheetControls.classList.remove('hidden');
      const scrapers = state.mites.filter((m) => m.role === 'scraper').length;
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      row.textContent = `Active Moss: ${state.mossSegments.length} segs · Assigned Scrapers: ${scrapers} · Next spread: ${Math.max(0, Math.ceil(state.mossSpreadTimer))}s`;
      this.sheetControls.appendChild(row);
    } else if (structureID === 'forge') {
      this.sheetControls.classList.remove('hidden');
      const forge = state.forge;

      // Smelt Recipe Pitch A & B
      const rowA = document.createElement('div');
      rowA.className = 'ctrl-row';
      const labelA = document.createElement('span');
      labelA.textContent = 'Smelt A (100)';
      const grpA = document.createElement('div');
      grpA.className = 'ctrl-btn-group';
      for (let i = 0; i < maxPitches; i++) {
        const p = PITCH_ORDER[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${forge.smeltPitchA === p ? 'active' : ''}`;
        btn.textContent = CURRENCY_SHORT[p];
        btn.disabled = p === forge.smeltPitchB;
        btn.addEventListener('click', () => this.callbacks.onSetSmeltRecipe(p, forge.smeltPitchB));
        grpA.appendChild(btn);
      }
      rowA.append(labelA, grpA);
      this.sheetControls.appendChild(rowA);

      const rowB = document.createElement('div');
      rowB.className = 'ctrl-row';
      const labelB = document.createElement('span');
      labelB.textContent = 'Smelt B (100)';
      const grpB = document.createElement('div');
      grpB.className = 'ctrl-btn-group';
      for (let i = 0; i < maxPitches; i++) {
        const p = PITCH_ORDER[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${forge.smeltPitchB === p ? 'active' : ''}`;
        btn.textContent = CURRENCY_SHORT[p];
        btn.disabled = p === forge.smeltPitchA;
        btn.addEventListener('click', () => this.callbacks.onSetSmeltRecipe(forge.smeltPitchA, p));
        grpB.appendChild(btn);
      }
      rowB.append(labelB, grpB);
      this.sheetControls.appendChild(rowB);

      // Queue buttons + Auto-smelt
      const qRow = document.createElement('div');
      qRow.className = 'ctrl-row';
      const qLabel = document.createElement('span');
      qLabel.textContent = `Queue: ${forge.smeltQueue} Al`;
      const qGrp = document.createElement('div');
      qGrp.className = 'ctrl-btn-group';
      for (const [cnt, txt] of [
        ['one', '+1 Al'],
        ['ten', '+10 Al'],
        ['max', 'Max']
      ] as Array<[BuyCount, string]>) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctrl-pill';
        btn.textContent = txt;
        btn.addEventListener('click', () => this.callbacks.onQueueSmelt(cnt));
        qGrp.appendChild(btn);
      }
      const autoBtn = document.createElement('button');
      autoBtn.type = 'button';
      autoBtn.className = `ctrl-pill ${forge.autoSmelt ? 'active' : ''}`;
      autoBtn.textContent = forge.autoSmelt ? 'Auto On' : 'Auto Off';
      autoBtn.addEventListener('click', () => this.callbacks.onSetAutoSmelt(!forge.autoSmelt));
      qGrp.appendChild(autoBtn);
      qRow.append(qLabel, qGrp);
      this.sheetControls.appendChild(qRow);

      // Smelt progress bar
      const track = document.createElement('div');
      track.className = 'smelt-progress-track';
      const fill = document.createElement('div');
      fill.className = 'smelt-progress-fill';
      fill.style.width = `${Math.round(Math.min(Math.max(forge.smeltProgress, 0), 1) * 100)}%`;
      track.appendChild(fill);
      this.sheetControls.appendChild(track);

      // Cast Secondary Bells retune rows
      for (const bell of state.secondaryBells) {
        const bRow = document.createElement('div');
        bRow.className = 'ctrl-row';
        const bLabel = document.createElement('button');
        bLabel.type = 'button';
        bLabel.className = 'ctrl-pill';
        bLabel.textContent = `Bell #${bell.id}`;
        bLabel.addEventListener('click', () => this.callbacks.onFocusWorldY(bell.position.y));
        const bGrp = document.createElement('div');
        bGrp.className = 'ctrl-btn-group';
        for (let i = 0; i < maxPitches; i++) {
          const p = PITCH_ORDER[i];
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.className = `ctrl-pill ${bell.pitch === p ? 'active' : ''}`;
          pBtn.textContent = CURRENCY_SHORT[p];
          pBtn.addEventListener('click', () => this.callbacks.onRetuneBell(bell.id, p));
          bGrp.appendChild(pBtn);
        }
        bRow.append(bLabel, bGrp);
        this.sheetControls.appendChild(bRow);
      }

      // Peal Loom button once unlocked
      if (sim.stats.isUnlocked('feature.peal_loom')) {
        const lRow = document.createElement('div');
        lRow.className = 'ctrl-row';
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'action-btn';
        openBtn.textContent = `Open Peal Loom (${state.loom.pattern.name})`;
        openBtn.addEventListener('click', () => this.openLoom(sim));
        lRow.appendChild(openBtn);
        this.sheetControls.appendChild(lRow);
      }
    } else if (structureID === 'polishing_rig' && sim.stats.value('wall.prism_slots') >= 1) {
      this.sheetControls.classList.remove('hidden');
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent = 'Prism Walls (+1 pitch)';
      const group = document.createElement('div');
      group.className = 'ctrl-btn-group';
      for (const side of ['left', 'right'] as const) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${state.prismWalls[side] ? 'active' : ''}`;
        btn.textContent = side === 'left' ? 'Left Wall' : 'Right Wall';
        btn.addEventListener('click', () => this.callbacks.onTogglePrismWall(side));
        group.appendChild(btn);
      }
      row.append(label, group);
      this.sheetControls.appendChild(row);
    } else if (structureID === 'striker_arm' && sim.stats.isUnlocked('feature.striker_offbeat')) {
      this.sheetControls.classList.remove('hidden');
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent = `Off-beat ${Math.round(state.striker.offbeatOffset * 100)}%`;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'ctrl-slider';
      slider.min = '0.1';
      slider.max = '0.9';
      slider.step = '0.05';
      slider.value = String(state.striker.offbeatOffset);
      slider.addEventListener('input', () => {
        this.callbacks.onSetStrikerOffset(Number(slider.value));
      });
      row.append(label, slider);
      this.sheetControls.appendChild(row);
    } else if (structureID === 'pylon_workshop' && state.pylons.length > 0) {
      this.sheetControls.classList.remove('hidden');
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent = 'Placed Pylons (tap to tune)';
      const group = document.createElement('div');
      group.className = 'ctrl-btn-group';
      for (const p of state.pylons) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${this.activePylonPopoverID === p.id ? 'active' : ''}`;
        btn.textContent = `#${p.id}${p.outputPitch ? ` ${CURRENCY_SHORT[p.outputPitch]}` : ''}`;
        btn.addEventListener('click', () => {
          this.callbacks.onFocusPylon(p.id);
          this.openPylonPopover(p.id, sim);
        });
        group.appendChild(btn);
      }
      row.append(label, group);
      this.sheetControls.appendChild(row);
    }
  }

  private renderLoomModal(sim: Simulation): void {
    const state = sim.snapshot;
    const loom = state.loom;
    this.toggleLoomEnabled.checked = loom.enabled;

    this.renderLoomPreview(sim);

    // Presets
    this.loomPresetsEl.innerHTML = '';
    for (let i = 0; i < PEAL_PRESETS.length; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ctrl-pill ${loom.activePresetIndex === i ? 'active' : ''}`;
      btn.textContent = PEAL_PRESETS[i].name;
      btn.addEventListener('click', () => this.callbacks.onLoadPealPreset(i));
      this.loomPresetsEl.appendChild(btn);
    }

    // 8-step x N-bell Grid
    this.loomGridEl.innerHTML = '';
    const bellRows: Array<{ id: number; label: string; pitch: Pitch }> = [
      { id: 0, label: `Great (${CURRENCY_SHORT[state.greatBellPitch]})`, pitch: state.greatBellPitch },
      ...state.secondaryBells.map((b) => ({
        id: b.id,
        label: `Bell #${b.id} (${CURRENCY_SHORT[b.pitch]})`,
        pitch: b.pitch
      }))
    ];

    const playheadStep = (loom.currentStep + LOOM_STEPS - 1) % LOOM_STEPS;
    for (const rowMeta of bellRows) {
      const rowEl = document.createElement('div');
      rowEl.className = 'loom-row';
      const lbl = document.createElement('span');
      lbl.className = 'loom-row-label';
      lbl.style.color = PITCH_HEX[rowMeta.pitch];
      lbl.textContent = rowMeta.label;
      rowEl.appendChild(lbl);

      const cells = loom.pattern.rows[rowMeta.id] ?? [];
      for (let s = 0; s < LOOM_STEPS; s++) {
        const cell = cells[s];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'loom-cell';
        if (s % 4 === 0) btn.classList.add('beat');
        if (cell?.active) {
          btn.classList.add('active');
          btn.style.background = PITCH_HEX[rowMeta.pitch];
        }
        if (cell?.accent) btn.classList.add('accent');
        if (loom.enabled && s === playheadStep) btn.classList.add('playhead');
        btn.setAttribute('aria-label', `${rowMeta.label} step ${s + 1}`);
        btn.addEventListener('click', () => {
          this.callbacks.onToggleLoomCell(rowMeta.id, s, this.loomAccentPaintMode);
        });
        rowEl.appendChild(btn);
      }
      this.loomGridEl.appendChild(rowEl);
    }

    // Footer: Accent paint mode + 3 Custom Save/Load slots
    this.loomFooterEl.innerHTML = '';
    if (sim.stats.isUnlocked('feature.loom_accent')) {
      const accBtn = document.createElement('button');
      accBtn.type = 'button';
      accBtn.className = `ctrl-pill ${this.loomAccentPaintMode ? 'active' : ''}`;
      accBtn.textContent = this.loomAccentPaintMode ? 'Accent Mode: ON' : 'Accent Mode';
      accBtn.addEventListener('click', () => {
        this.loomAccentPaintMode = !this.loomAccentPaintMode;
        this.renderLoomModal(sim);
      });
      this.loomFooterEl.appendChild(accBtn);
    }

    const slotGrp = document.createElement('div');
    slotGrp.className = 'ctrl-btn-group';
    for (let slot = 0; slot < LOOM_CUSTOM_SLOTS; slot++) {
      const hasSaved = Boolean(loom.customSlots[slot]);
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'ctrl-pill';
      saveBtn.textContent = `Save ${slot + 1}`;
      saveBtn.addEventListener('click', () => this.callbacks.onSavePealSlot(slot));
      slotGrp.appendChild(saveBtn);

      if (hasSaved) {
        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'ctrl-pill active';
        loadBtn.textContent = `Load ${slot + 1}`;
        loadBtn.addEventListener('click', () => this.callbacks.onLoadPealSlot(slot));
        slotGrp.appendChild(loadBtn);
      }
    }
    this.loomFooterEl.appendChild(slotGrp);
  }

  private renderLoomPreview(sim: Simulation): void {
    const ctx = this.loomPreviewCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.loomPreviewCanvas.width;
    const h = this.loomPreviewCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const worldW = sim.content.constants.world.width;
    const maxY = Math.max(1, sim.snapshot.unlockedChambers) * sim.content.constants.world.chamberHeight;
    const sx = w / worldW;
    const sy = h / maxY;

    // Draw miniature rings of live active waves
    const dt = 1 / 60;
    for (const wave of sim.activeWaves) {
      const age = Math.max(0, (sim.snapshot.tick - wave.birthTick) * dt);
      const r = waveRadius(wave, age);
      ctx.beginPath();
      ctx.ellipse(wave.origin.x * sx, h - wave.origin.y * sy, r * sx, r * sy, 0, 0, Math.PI * 2);
      ctx.strokeStyle = PITCH_HEX[wave.pitch];
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Draw bell dots
    const bells = [
      { x: sim.content.constants.world.bellX, y: 0, pitch: sim.snapshot.greatBellPitch },
      ...sim.snapshot.secondaryBells.map((b) => ({ x: b.position.x, y: b.position.y, pitch: b.pitch }))
    ];
    for (const b of bells) {
      ctx.beginPath();
      ctx.arc(b.x * sx, h - Math.max(4, b.y * sy), 3.5, 0, Math.PI * 2);
      ctx.fillStyle = PITCH_HEX[b.pitch];
      ctx.fill();
    }
  }

  private renderPylonPopover(sim: Simulation): void {
    const id = this.activePylonPopoverID;
    if (id === null) return;
    const pylon = sim.snapshot.pylons.find((p) => p.id === id);
    if (!pylon) {
      this.closePylonPopover();
      return;
    }

    this.pylonPopoverTitle.textContent = `Pylon #${pylon.id}`;
    this.pylonPopoverBody.innerHTML = '';

    const hint = document.createElement('div');
    hint.className = 'ctrl-row';
    hint.textContent = 'Drag Pylon directly in the cavern to reposition.';
    this.pylonPopoverBody.appendChild(hint);

    if (sim.stats.isUnlocked('feature.pylon_delay_dial')) {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent = `Delay ${pylon.delay.toFixed(2)}s`;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'ctrl-slider';
      slider.min = String(sim.content.constants.pylons.minDelay);
      slider.max = String(sim.content.constants.pylons.maxDelay);
      slider.step = '0.01';
      slider.value = String(pylon.delay);
      slider.addEventListener('input', () => {
        const val = Number(slider.value);
        label.textContent = `Delay ${val.toFixed(2)}s`;
        this.callbacks.onConfigurePylon(pylon.id, val, undefined);
      });
      row.append(label, slider);
      this.pylonPopoverBody.appendChild(row);
    } else {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      row.textContent = `Delay: ${pylon.delay.toFixed(2)}s (Unlock Delay Dial to tune)`;
      this.pylonPopoverBody.appendChild(row);
    }

    if (sim.stats.isUnlocked('feature.pylon_transposer')) {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const label = document.createElement('span');
      label.textContent = 'Output Pitch';
      const group = document.createElement('div');
      group.className = 'ctrl-btn-group';

      const options: Array<Pitch | null> = [null];
      const maxPitches = Math.min(sim.snapshot.unlockedChambers, PITCH_ORDER.length);
      for (let i = 0; i < maxPitches; i++) options.push(PITCH_ORDER[i]);

      for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${pylon.outputPitch === opt ? 'active' : ''}`;
        btn.textContent = opt === null ? 'Auto' : CURRENCY_SHORT[opt];
        btn.addEventListener('click', () => {
          this.callbacks.onConfigurePylon(pylon.id, undefined, opt);
          this.renderPylonPopover(sim);
        });
        group.appendChild(btn);
      }
      row.append(label, group);
      this.pylonPopoverBody.appendChild(row);
    }
  }

  private computeBatchCost(
    def: UpgradeDef,
    currentLevel: number,
    balance: number
  ): { totalCost: number; buyQty: number } {
    const remaining = def.max - currentLevel;
    const baseCurr = upgradeCurrencyForLevel(def, currentLevel);
    if (this.buyCount === 'one' || remaining <= 1) {
      return { totalCost: upgradeCostForLevel(def, currentLevel), buyQty: 1 };
    }
    const limit = this.buyCount === 'ten' ? Math.min(10, remaining) : remaining;
    let total = 0;
    let qty = 0;
    for (let i = 0; i < limit; i++) {
      if (upgradeCurrencyForLevel(def, currentLevel + i) !== baseCurr) break;
      const c = upgradeCostForLevel(def, currentLevel + i);
      if (canAfford(total + c, balance)) {
        total += c;
        qty += 1;
      } else {
        break;
      }
    }
    if (qty === 0) {
      return { totalCost: upgradeCostForLevel(def, currentLevel), buyQty: 1 };
    }
    return { totalCost: total, buyQty: qty };
  }

  private createDockButton(structureID: string, label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-btn';
    btn.dataset.structureId = structureID;
    btn.innerHTML = `
      <span class="dock-icon" aria-hidden="true">${STRUCTURE_ICONS[structureID] ?? ''}</span>
      <span class="dock-label"></span>
      <span class="dock-badge hidden">0</span>
    `;
    (btn.querySelector('.dock-label') as HTMLElement).textContent = label;
    btn.addEventListener('click', () => {
      this.openStructure(structureID);
    });
    return btn;
  }

  private createUpgradeCardRow(def: UpgradeDef): HTMLElement {
    const row = document.createElement('div');
    row.className = 'upgrade-card-row';
    row.dataset.upgradeRow = def.id;
    row.innerHTML = `
      <div class="card-main">
        <div class="card-info">
          <div class="card-title-line">
            <span class="card-title"></span>
            <span class="card-lvl"></span>
          </div>
          <span class="card-delta"></span>
        </div>
        <button class="buy-btn" type="button"></button>
      </div>
      <div class="touches-row"></div>
    `;

    const buyBtn = row.querySelector('.buy-btn') as HTMLButtonElement;
    buyBtn.addEventListener('click', () => {
      this.callbacks.onBuyUpgrade(def.id, this.buyCount);
    });
    buyBtn.addEventListener('pointerdown', () => {
      this.stopHoldRepeat();
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = window.setInterval(() => {
          if (buyBtn.disabled) {
            this.stopHoldRepeat();
            return;
          }
          this.callbacks.onBuyUpgrade(def.id, this.buyCount);
        }, 125);
      }, 360);
    });
    buyBtn.addEventListener('pointerup', () => this.stopHoldRepeat());
    buyBtn.addEventListener('pointerleave', () => this.stopHoldRepeat());
    buyBtn.addEventListener('pointercancel', () => this.stopHoldRepeat());

    const touchesRow = row.querySelector('.touches-row') as HTMLElement;
    for (const tag of def.touches) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'touches-chip';
      chip.textContent = TOUCHES_LABELS[tag] ?? tag;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onHighlightSystem(tag);
      });
      touchesRow.appendChild(chip);
    }

    return row;
  }

  private stopHoldRepeat(): void {
    if (this.holdTimer !== null) {
      window.clearTimeout(this.holdTimer);
      window.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
  }
}
