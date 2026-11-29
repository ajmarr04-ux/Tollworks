import './styles.css';
import { WebAudioEngine } from './audio/WebAudioEngine';
import { loadContentDB } from './core/content';
import { createInitialGameState, Simulation } from './core/simulation';
import type { PlayerCommand } from './core/types';
import { SaveManager } from './persistence/SaveManager';
import { CavernRenderer } from './scene/CavernRenderer';
import { MAX_RENDERED_WAVES, WaveWebGLRenderer } from './scene/WaveWebGLRenderer';
import { HUDController } from './ui/HUDController';

const MAX_STEPS_PER_FRAME = 5;
const HUD_UPDATE_INTERVAL_SEC = 0.1;
const AUTOSAVE_INTERVAL_SEC = 30.0;
const BELL_HIT_RADIUS_WORLD = 78;

const content = loadContentDB();
const worldW = content.constants.world.width;
const worldH = content.constants.world.chamberHeight;

const saved = SaveManager.load();
const initialSettings = SaveManager.loadSettings();
let simulation = new Simulation(content, saved?.state ?? createInitialGameState(content, 1n));
const audio = new WebAudioEngine();

const stageEl = document.getElementById('cavern-stage') as HTMLElement;
const waveCanvas = document.getElementById('wave-canvas') as HTMLCanvasElement;
const cavernCanvas = document.getElementById('cavern-canvas') as HTMLCanvasElement;

const waveRenderer = new WaveWebGLRenderer(waveCanvas, worldW, worldH);
const cavernRenderer = new CavernRenderer(cavernCanvas, worldW, worldH);
cavernRenderer.setReduceMotion(initialSettings.reduceMotion);

const pendingCommands: PlayerCommand[] = [];
let accumulator = 0;
let hudAccumulator = 0;
let autosaveAccumulator = 0;
let lastFrameTime = performance.now();
let canvasPixelW = 390;
let canvasPixelH = 700;

const hud = new HUDController(
  {
    onBuyUpgrade: (upgradeID, count) => {
      audio.unlock();
      pendingCommands.push({ type: 'buy', upgradeID, count });
    },
    onHighlightSystem: (tag) => {
      cavernRenderer.highlightSystem(tag);
    },
    onToggleSound: () => {
      audio.unlock();
      audio.isEnabled = !audio.isEnabled;
      return audio.isEnabled;
    },
    onSettingsChanged: (settings) => {
      cavernRenderer.setReduceMotion(settings.reduceMotion);
      hud.update(simulation);
    },
    onExportCode: () => SaveManager.exportBase64(simulation.snapshot),
    onImportCode: (code) => {
      const imported = SaveManager.importBase64(code);
      if (!imported) return false;
      simulation = new Simulation(content, imported);
      SaveManager.save(simulation.snapshot);
      hud.update(simulation);
      return true;
    },
    onResetProgress: () => {
      simulation = new Simulation(content, createInitialGameState(content, 1n));
      hud.update(simulation);
    }
  },
  initialSettings
);

function resizeCanvases(): void {
  const rect = stageEl.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvasPixelW = Math.max(1, Math.floor(rect.width * dpr));
  canvasPixelH = Math.max(1, Math.floor(rect.height * dpr));

  waveCanvas.width = canvasPixelW;
  waveCanvas.height = canvasPixelH;
  cavernCanvas.width = canvasPixelW;
  cavernCanvas.height = canvasPixelH;

  waveRenderer.resize(canvasPixelW, canvasPixelH);
}

resizeCanvases();
window.addEventListener('resize', resizeCanvases);
const resizeObserver = new ResizeObserver(resizeCanvases);
resizeObserver.observe(stageEl);

// Direct pointerdown on the cavern stage for zero-frame bell tap latency on iPhone Safari
cavernCanvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  const rect = cavernCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const worldX = ((e.clientX - rect.left) / rect.width) * worldW;
  const worldY = (1 - (e.clientY - rect.top) / rect.height) * worldH;

  const bellX = content.constants.world.bellX;
  const bellY = 30;
  if (
    Math.abs(worldX - bellX) <= BELL_HIT_RADIUS_WORLD &&
    Math.abs(worldY - bellY) <= BELL_HIT_RADIUS_WORLD
  ) {
    const effectiveA0 = simulation.stats.value('bell.great.a0') * simulation.pileDampeningFactor;
    audio.playStrikeImmediately(simulation.snapshot.greatBellPitch, effectiveA0);
    cavernRenderer.triggerBellRecoil(false);
    pendingCommands.push({ type: 'strike', bellID: 0 });
    return;
  }

  const tappedStructure = cavernRenderer.hitTestStructure(worldX, worldY, simulation);
  if (tappedStructure) {
    hud.openStructure(tappedStructure);
    hud.update(simulation);
  }
});

// Auto-save on tab hide / app backgrounding
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    SaveManager.save(simulation.snapshot);
  } else {
    lastFrameTime = performance.now();
  }
});
window.addEventListener('pagehide', () => {
  SaveManager.save(simulation.snapshot);
});

hud.update(simulation);

function frame(now: number): void {
  const dtFrame = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.1);
  lastFrameTime = now;

  accumulator += dtFrame;
  hudAccumulator += dtFrame;
  autosaveAccumulator += dtFrame;

  const fixedDT = Simulation.fixedDeltaTime;
  let steps = 0;
  let discoveryTriggered = false;

  while (accumulator >= fixedDT && steps < MAX_STEPS_PER_FRAME) {
    const cmds = pendingCommands.splice(0, pendingCommands.length);
    const events = simulation.step(cmds);
    for (const ev of events) {
      audio.handleEvent(ev);
      cavernRenderer.handleEvent(ev, simulation);
      if (ev.type === 'discovery') {
        hud.showDiscovery(ev.id, simulation);
        discoveryTriggered = true;
      }
    }
    accumulator -= fixedDT;
    steps += 1;
  }

  if (steps === MAX_STEPS_PER_FRAME && accumulator > fixedDT) {
    accumulator = 0;
  }

  if (discoveryTriggered) {
    SaveManager.save(simulation.snapshot);
    hud.update(simulation);
  }

  const interpFraction = Math.min(Math.max(accumulator / fixedDT, 0), 1);
  const topWaves = simulation.topWavesForRendering(MAX_RENDERED_WAVES);
  waveRenderer.render(
    topWaves,
    simulation.stats.value('wall.reflectivity'),
    simulation.snapshot.tick,
    interpFraction
  );
  cavernRenderer.render(
    simulation,
    dtFrame,
    interpFraction * fixedDT,
    canvasPixelW,
    canvasPixelH
  );

  if (hudAccumulator >= HUD_UPDATE_INTERVAL_SEC) {
    hudAccumulator = 0;
    hud.update(simulation);
  }

  if (autosaveAccumulator >= AUTOSAVE_INTERVAL_SEC) {
    autosaveAccumulator = 0;
    SaveManager.save(simulation.snapshot);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
