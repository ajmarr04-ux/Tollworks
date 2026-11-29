import {
  DISCOVERY_CAPTIONS,
  M2_STRUCTURES,
  TOUCHES_LABELS,
  UPGRADE_DISPLAY
} from '../core/content';
import { formatNumber } from '../core/numberFormat';
import type { Simulation } from '../core/simulation';
import { StatSheet } from '../core/statSheet';
import type { BuyCount, UpgradeDef } from '../core/types';
import { canAfford, upgradeCostForLevel } from '../core/types';
import type { UserSettings } from '../persistence/SaveManager';
import { SaveManager } from '../persistence/SaveManager';

const STRUCTURE_ICONS: Record<string, string> = {
  great_bell:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>',
  mite_burrow:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="5"></circle><path d="M9 9 7 5"></path><path d="M15 9l2-4"></path><path d="M5 18h14"></path></svg>',
  striker_arm:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 16 14"></polyline></svg>',
  polishing_rig:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16"></path><path d="M20 4v16"></path><path d="M9 12h6"></path><path d="M12 9l3 3-3 3"></path></svg>'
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

export interface HUDCallbacks {
  onBuyUpgrade: (upgradeID: string, count: BuyCount) => void;
  onHighlightSystem: (tag: string) => void;
  onToggleSound: () => boolean;
  onSettingsChanged: (settings: UserSettings) => void;
  onExportCode: () => string;
  onImportCode: (code: string) => boolean;
  onResetProgress: () => void;
}

export class HUDController {
  private readonly currencyChip = document.getElementById('currency-chip') as HTMLElement;
  private readonly quartzValue = document.getElementById('quartz-value') as HTMLElement;
  private readonly miteBadge = document.getElementById('mite-badge') as HTMLElement;
  private readonly captionBanner = document.getElementById('caption-banner') as HTMLElement;
  private readonly sliceCompleteBadge = document.getElementById(
    'slice-complete-badge'
  ) as HTMLElement;

  private readonly structureDock = document.getElementById('structure-dock') as HTMLElement;
  private readonly dockStrip = document.getElementById('dock-strip') as HTMLElement;
  private readonly structureSheet = document.getElementById('structure-sheet') as HTMLElement;
  private readonly sheetTitle = document.getElementById('sheet-title') as HTMLElement;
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
  private readonly btnReset = document.getElementById('btn-reset-save') as HTMLButtonElement;
  private readonly saveTextarea = document.getElementById('save-code-input') as HTMLTextAreaElement;
  private readonly saveStatus = document.getElementById('save-status') as HTMLElement;
  private readonly toggleScientific = document.getElementById(
    'toggle-scientific'
  ) as HTMLInputElement;
  private readonly toggleReduceMotion = document.getElementById(
    'toggle-reduce-motion'
  ) as HTMLInputElement;

  private readonly dockButtons = new Map<string, HTMLButtonElement>();
  private openStructureID: string | null = null;
  private renderedSheetStructure: string | null = null;
  private buyCount: BuyCount = 'one';
  private settings: UserSettings;
  private lastDiscoveryShown: string | null = null;
  private resetArmed = false;
  private holdTimer: number | null = null;

  constructor(private readonly callbacks: HUDCallbacks, initialSettings: UserSettings) {
    this.settings = { ...initialSettings };
    this.toggleScientific.checked = this.settings.scientificNotation;
    this.toggleReduceMotion.checked = this.settings.reduceMotion;

    this.btnCloseSheet.addEventListener('click', () => {
      this.closeSheet();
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
      this.iconSoundOn.classList.toggle('hidden', !enabled);
      this.iconSoundOff.classList.toggle('hidden', enabled);
      this.btnSound.classList.toggle('muted', !enabled);
    });

    this.btnSave.addEventListener('click', () => {
      this.resetArmed = false;
      this.btnReset.textContent = 'Reset Progress';
      this.saveStatus.textContent = '';
      this.saveModal.classList.remove('hidden');
    });

    this.btnCloseModal.addEventListener('click', () => {
      this.saveModal.classList.add('hidden');
    });

    this.saveModal.addEventListener('click', (e) => {
      if (e.target === this.saveModal) {
        this.saveModal.classList.add('hidden');
      }
    });

    this.toggleScientific.addEventListener('change', () => {
      this.settings.scientificNotation = this.toggleScientific.checked;
      SaveManager.saveSettings(this.settings);
      this.callbacks.onSettingsChanged({ ...this.settings });
    });

    this.toggleReduceMotion.addEventListener('change', () => {
      this.settings.reduceMotion = this.toggleReduceMotion.checked;
      SaveManager.saveSettings(this.settings);
      this.callbacks.onSettingsChanged({ ...this.settings });
    });

    this.btnExport.addEventListener('click', async () => {
      const code = this.callbacks.onExportCode();
      this.saveTextarea.value = code;
      try {
        await navigator.clipboard.writeText(code);
        this.saveStatus.textContent = 'Save code copied to clipboard.';
      } catch {
        this.saveTextarea.select();
        this.saveStatus.textContent = 'Save code generated above — copy it manually.';
      }
    });

    this.btnImport.addEventListener('click', () => {
      const ok = this.callbacks.onImportCode(this.saveTextarea.value);
      this.saveStatus.textContent = ok
        ? 'Save imported! Progress restored.'
        : 'Invalid save code. Please check and try again.';
    });

    this.btnReset.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.btnReset.textContent = 'Tap again to confirm reset';
        return;
      }
      this.resetArmed = false;
      this.btnReset.textContent = 'Reset Progress';
      SaveManager.clear();
      this.closeSheet();
      this.callbacks.onResetProgress();
      this.lastDiscoveryShown = null;
      this.saveModal.classList.add('hidden');
    });

    // Prevent stage bell taps from firing through the slide-up sheet
    this.structureSheet.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
  }

  openStructure(structureID: string): void {
    if (this.openStructureID === structureID) {
      this.closeSheet();
      return;
    }
    this.openStructureID = structureID;
    this.renderedSheetStructure = null;
    const meta = M2_STRUCTURES.find((s) => s.id === structureID);
    this.sheetTitle.textContent = meta?.name ?? structureID;
    this.structureSheet.classList.remove('hidden');
  }

  closeSheet(): void {
    this.stopHoldRepeat();
    this.openStructureID = null;
    this.renderedSheetStructure = null;
    this.structureSheet.classList.add('hidden');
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

    this.currencyChip.classList.toggle('hidden', !hasStruck);
    this.sliceCompleteBadge.classList.toggle(
      'hidden',
      !state.unlockedDiscoveries.includes('discovery.seal1_broken')
    );

    if (hasStruck) {
      this.quartzValue.textContent = formatNumber(state.currencies.quartz, sci);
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
    for (const struct of M2_STRUCTURES) {
      const unlocked = state.unlockedDiscoveries.includes(struct.unlockDiscovery);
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

    // Update open Structure Upgrade Sheet
    if (this.openStructureID) {
      this.updateSheet(this.openStructureID, sim, sci);
    }
  }

  private countAffordableUpgrades(structureID: string, sim: Simulation): number {
    const state = sim.snapshot;
    let count = 0;
    for (const def of sim.content.upgrades) {
      if (def.structure !== structureID) continue;
      if (def.unlock && !state.unlockedDiscoveries.includes(def.unlock)) continue;
      const level = state.upgradeLevels[def.id] ?? 0;
      if (level >= def.max) continue;
      const cost = upgradeCostForLevel(def, level);
      if (canAfford(cost, state.currencies[def.cost.currency] ?? 0)) {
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

    const state = sim.snapshot;
    for (const def of upgrades) {
      const row = this.sheetCards.querySelector<HTMLElement>(
        `[data-upgrade-row="${def.id}"]`
      );
      if (!row) continue;

      const unlocked = !def.unlock || state.unlockedDiscoveries.includes(def.unlock);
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

      const level = state.upgradeLevels[def.id] ?? 0;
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
        const nextStats = StatSheet.previewNextLevel(sim.content, state.upgradeLevels, def.id);
        const nextText = meta ? meta.formatStat(nextStats) : '';
        deltaEl.textContent = currentText && nextText ? `${currentText} → ${nextText}` : '';

        const { totalCost, buyQty } = this.computeBatchCost(def, level, state.currencies[def.cost.currency] ?? 0);
        const oneCost = upgradeCostForLevel(def, level);
        const affordable = canAfford(oneCost, state.currencies[def.cost.currency] ?? 0);
        const currLabel = CURRENCY_SHORT[def.cost.currency] ?? def.cost.currency;
        const displayCost = buyQty > 1 ? totalCost : oneCost;
        const qtySuffix = buyQty > 1 ? ` (×${buyQty})` : '';

        buyBtn.textContent = `${formatNumber(displayCost, sci)} ${currLabel}${qtySuffix}`;
        buyBtn.disabled = !affordable;
        buyBtn.classList.toggle('affordable', affordable);
        row.classList.toggle('affordable', affordable);
      }
    }
  }

  private computeBatchCost(
    def: UpgradeDef,
    currentLevel: number,
    balance: number
  ): { totalCost: number; buyQty: number } {
    const remaining = def.max - currentLevel;
    if (this.buyCount === 'one' || remaining <= 1) {
      return { totalCost: upgradeCostForLevel(def, currentLevel), buyQty: 1 };
    }
    const limit = this.buyCount === 'ten' ? Math.min(10, remaining) : remaining;
    let total = 0;
    let qty = 0;
    for (let i = 0; i < limit; i++) {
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
