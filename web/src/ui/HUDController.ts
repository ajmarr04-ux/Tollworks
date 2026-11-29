import {
  DISCOVERY_CAPTIONS,
  M3_STRUCTURES,
  TOUCHES_LABELS,
  UPGRADE_DISPLAY
} from '../core/content';
import { formatNumber } from '../core/numberFormat';
import type { Simulation } from '../core/simulation';
import { StatSheet } from '../core/statSheet';
import type { BuyCount, Pitch, UpgradeDef } from '../core/types';
import {
  canAfford,
  PITCH_ORDER,
  upgradeCostForLevel,
  upgradeCurrencyForLevel
} from '../core/types';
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
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16"></path><path d="M20 4v16"></path><path d="M9 12h6"></path><path d="M12 9l3 3-3 3"></path></svg>',
  tuning_hall:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v7a4 4 0 0 0 8 0V3"></path><path d="M12 14v7"></path></svg>',
  listening_post:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M6.3 6.3a8 8 0 0 0 0 11.4"></path><path d="M17.7 6.3a8 8 0 0 1 0 11.4"></path></svg>',
  pylon_workshop:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 20 12 12 22 4 12 12 2"></polygon><circle cx="12" cy="12" r="2"></circle></svg>'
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
  violet: 'Violet (A)'
};

export interface HUDCallbacks {
  onBuyUpgrade: (upgradeID: string, count: BuyCount) => void;
  onRetuneBell: (pitch: Pitch) => void;
  onSetMiteRoles: (climbers: number) => void;
  onTogglePrismWall: (side: 'left' | 'right') => void;
  onSetStrikerOffset: (offset: number) => void;
  onConfigurePylon: (id: number, delay?: number, pitch?: Pitch | null) => void;
  onFocusPylon: (id: number) => void;
  onHighlightSystem: (tag: string) => void;
  onToggleSound: () => boolean;
  onSettingsChanged: (settings: UserSettings) => void;
  onExportCode: () => string;
  onImportCode: (code: string) => boolean;
  onResetProgress: () => void;
}

export class HUDController {
  private readonly humBarTrack = document.getElementById('hum-bar-track') as HTMLElement;
  private readonly humBarFill = document.getElementById('hum-bar-fill') as HTMLElement;
  private readonly humLabel = document.getElementById('hum-label') as HTMLElement;

  private readonly currencyChip = document.getElementById('currency-chip') as HTMLElement;
  private readonly quartzValue = document.getElementById('quartz-value') as HTMLElement;
  private readonly amberItem = document.getElementById('amber-item') as HTMLElement;
  private readonly amberValue = document.getElementById('amber-value') as HTMLElement;
  private readonly cobaltItem = document.getElementById('cobalt-item') as HTMLElement;
  private readonly cobaltValue = document.getElementById('cobalt-value') as HTMLElement;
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
  private activePylonPopoverID: number | null = null;
  private buyCount: BuyCount = 'one';
  private settings: UserSettings;
  private lastDiscoveryShown: string | null = null;
  private resetArmed = false;
  private holdTimer: number | null = null;

  constructor(private readonly callbacks: HUDCallbacks, initialSettings: UserSettings) {
    this.settings = { ...initialSettings };
    this.toggleScientific.checked = this.settings.scientificNotation;
    this.toggleReduceMotion.checked = this.settings.reduceMotion;

    this.btnCloseSheet.addEventListener('click', () => this.closeSheet());
    this.btnClosePylonPopover.addEventListener('click', () => this.closePylonPopover());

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

    this.btnCloseModal.addEventListener('click', () => this.saveModal.classList.add('hidden'));
    this.saveModal.addEventListener('click', (e) => {
      if (e.target === this.saveModal) this.saveModal.classList.add('hidden');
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
      this.closePylonPopover();
      this.callbacks.onResetProgress();
      this.lastDiscoveryShown = null;
      this.saveModal.classList.add('hidden');
    });

    this.structureSheet.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.pylonPopover.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  openStructure(structureID: string): void {
    if (this.openStructureID === structureID) {
      this.closeSheet();
      return;
    }
    this.openStructureID = structureID;
    this.renderedSheetStructure = null;
    const meta = M3_STRUCTURES.find((s) => s.id === structureID);
    this.sheetTitle.textContent = meta?.name ?? structureID;
    this.structureSheet.classList.remove('hidden');
  }

  closeSheet(): void {
    this.stopHoldRepeat();
    this.openStructureID = null;
    this.renderedSheetStructure = null;
    this.structureSheet.classList.add('hidden');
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
    this.sliceCompleteBadge.classList.toggle('hidden', state.unlockedChambers < 4);

    if (hasStruck) {
      this.quartzValue.textContent = formatNumber(state.currencies.quartz, sci);

      const showAmber = state.unlockedChambers >= 2 || state.lifetimeCurrencies.amber > 0;
      this.amberItem.classList.toggle('hidden', !showAmber);
      if (showAmber) {
        this.amberValue.textContent = formatNumber(state.currencies.amber, sci);
      }

      const showCobalt = state.unlockedChambers >= 3 || state.lifetimeCurrencies.cobalt > 0;
      this.cobaltItem.classList.toggle('hidden', !showCobalt);
      if (showCobalt) {
        this.cobaltValue.textContent = formatNumber(state.currencies.cobalt, sci);
      }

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
    for (const struct of M3_STRUCTURES) {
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

    if (this.openStructureID) {
      this.updateSheet(this.openStructureID, sim, sci);
    }
    if (this.activePylonPopoverID !== null) {
      if (!state.pylons.some((p) => p.id === this.activePylonPopoverID)) {
        this.closePylonPopover();
      }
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
      const curr = upgradeCurrencyForLevel(def, level);
      if (canAfford(cost, state.currencies[curr] ?? 0)) {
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

        const curr = upgradeCurrencyForLevel(def, level);
        const balance = state.currencies[curr] ?? 0;
        const { totalCost, buyQty } = this.computeBatchCost(def, level, balance);
        const oneCost = upgradeCostForLevel(def, level);
        const affordable = canAfford(oneCost, balance);
        const currLabel = CURRENCY_SHORT[curr] ?? curr;
        const displayCost = buyQty > 1 ? totalCost : oneCost;
        const qtySuffix = buyQty > 1 ? ` (×${buyQty})` : '';

        buyBtn.textContent = `${formatNumber(displayCost, sci)} ${currLabel}${qtySuffix}`;
        buyBtn.disabled = !affordable;
        buyBtn.classList.toggle('affordable', affordable);
        row.classList.toggle('affordable', affordable);
      }
    }
  }

  private renderSheetControls(structureID: string, sim: Simulation, sci: boolean): void {
    const state = sim.snapshot;
    this.sheetControls.innerHTML = '';
    this.sheetControls.classList.add('hidden');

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
      const maxPitches = Math.min(state.unlockedChambers, 3);
      for (let i = 0; i < maxPitches; i++) {
        const pitch = PITCH_ORDER[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-pill ${state.greatBellPitch === pitch ? 'active' : ''}`;
        btn.textContent = PITCH_LABEL[pitch];
        btn.addEventListener('click', () => this.callbacks.onRetuneBell(pitch));
        group.appendChild(btn);
      }
      row.append(label, group);
      this.sheetControls.appendChild(row);
    } else if (structureID === 'listening_post') {
      this.sheetControls.classList.remove('hidden');
      const ls = sim.listeningStats;
      const grid = document.createElement('div');
      grid.className = 'stats-grid';

      const totalRate =
        ls.shardsPerSecByPitch.quartz +
        ls.shardsPerSecByPitch.amber +
        ls.shardsPerSecByPitch.cobalt;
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
    } else if (structureID === 'mite_burrow' && sim.stats.isUnlocked('feature.climber_role')) {
      this.sheetControls.classList.remove('hidden');
      const total = state.mites.length;
      const climbers = state.mites.filter((m) => m.role === 'climber').length;
      const carriers = total - climbers;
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
        this.callbacks.onSetMiteRoles(Number(slider.value));
      });
      row.append(label, slider);
      this.sheetControls.appendChild(row);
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
      const maxPitches = Math.min(sim.snapshot.unlockedChambers, 3);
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
