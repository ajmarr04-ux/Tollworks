import { DISCOVERY_CAPTIONS } from '../core/content';
import { formatNumber } from '../core/numberFormat';
import type { Simulation } from '../core/simulation';
import { canAfford, upgradeCostForLevel } from '../core/types';
import { SaveManager } from '../persistence/SaveManager';

const M1_UPGRADE_ORDER: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'bell.heavier_clapper', title: 'Heavier Clapper' },
  { id: 'bell.bronze_lip', title: 'Bronze Lip' },
  { id: 'mite.hatch', title: 'Hatch Mite' },
  { id: 'mite.quick_feet', title: 'Quick Feet' },
  { id: 'mite.deep_pockets', title: 'Deep Pockets' },
  { id: 'bell.bell_stand', title: 'Bell Stand' },
  { id: 'striker.build', title: 'Build Striker' },
  { id: 'striker.tempo', title: 'Tempo' }
];

export interface HUDCallbacks {
  onBuyUpgrade: (upgradeID: string) => void;
  onToggleSound: () => boolean;
  onGetStateForExport: () => ReturnType<Simulation['snapshot']['crystals']['slice']> extends never
    ? never
    : Simulation;
  onImportState: (code: string) => boolean;
  onResetState: () => void;
}

export class HUDController {
  private readonly currencyChip = document.getElementById('currency-chip') as HTMLElement;
  private readonly quartzValue = document.getElementById('quartz-value') as HTMLElement;
  private readonly miteBadge = document.getElementById('mite-badge') as HTMLElement;
  private readonly captionBanner = document.getElementById('caption-banner') as HTMLElement;
  private readonly upgradeDock = document.getElementById('upgrade-dock') as HTMLElement;
  private readonly upgradeStrip = document.getElementById('upgrade-strip') as HTMLElement;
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

  private readonly cardButtons = new Map<string, HTMLButtonElement>();
  private lastDiscoveryShown: string | null = null;
  private resetArmed = false;

  constructor(private readonly callbacks: {
    onBuyUpgrade: (upgradeID: string) => void;
    onToggleSound: () => boolean;
    onExportCode: () => string;
    onImportCode: (code: string) => boolean;
    onResetProgress: () => void;
  }) {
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
      this.callbacks.onResetProgress();
      this.lastDiscoveryShown = null;
      this.saveModal.classList.add('hidden');
    });
  }

  showDiscovery(discoveryID: string, sim: Simulation): void {
    if (discoveryID === this.lastDiscoveryShown) return;
    this.lastDiscoveryShown = discoveryID;
    const def = sim.content.discoveriesByID.get(discoveryID);
    if (def) {
      this.captionBanner.textContent = DISCOVERY_CAPTIONS[def.captionKey] ?? def.captionKey;
    }
  }

  update(sim: Simulation): void {
    const state = sim.snapshot;
    const hasStruck = state.unlockedDiscoveries.includes('discovery.first_strike');

    this.currencyChip.classList.toggle('hidden', !hasStruck);
    if (hasStruck) {
      this.quartzValue.textContent = formatNumber(state.currencies.quartz);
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

    let visibleCount = 0;
    for (const entry of M1_UPGRADE_ORDER) {
      const def = sim.content.upgradesByID.get(entry.id);
      if (!def) continue;
      const unlocked = !def.unlock || state.unlockedDiscoveries.includes(def.unlock);

      let btn = this.cardButtons.get(entry.id);
      if (!unlocked) {
        if (btn) btn.classList.add('hidden');
        continue;
      }

      visibleCount += 1;
      if (!btn) {
        btn = this.createCardButton(entry.id, entry.title);
        this.cardButtons.set(entry.id, btn);
        this.upgradeStrip.appendChild(btn);
      }

      btn.classList.remove('hidden');
      const level = state.upgradeLevels[def.id] ?? 0;
      const isMaxed = level >= def.max;
      const nextCost = isMaxed ? 0 : upgradeCostForLevel(def, level);
      const affordable = !isMaxed && canAfford(nextCost, state.currencies[def.cost.currency] ?? 0);

      const lvlEl = btn.querySelector('.upgrade-lvl') as HTMLElement;
      const costEl = btn.querySelector('.upgrade-cost') as HTMLElement;
      lvlEl.textContent = `${level}/${def.max}`;
      costEl.textContent = isMaxed ? 'MAX' : `${formatNumber(nextCost)} Q`;

      btn.classList.toggle('affordable', affordable);
      btn.disabled = !affordable;
    }

    this.upgradeDock.classList.toggle('hidden', visibleCount === 0);
  }

  private createCardButton(id: string, title: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'upgrade-card';
    btn.dataset.upgradeId = id;
    btn.innerHTML = `
      <span class="upgrade-top">
        <span class="upgrade-title"></span>
        <span class="upgrade-lvl"></span>
      </span>
      <span class="upgrade-cost"></span>
    `;
    (btn.querySelector('.upgrade-title') as HTMLElement).textContent = title;
    btn.addEventListener('click', () => {
      this.callbacks.onBuyUpgrade(id);
    });
    return btn;
  }
}
