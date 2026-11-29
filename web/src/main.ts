import './styles.css';
import { WebAudioEngine } from './audio/WebAudioEngine';
import { loadContentDB } from './core/content';
import { isValidPylonPosition } from './core/pylonSystem';
import { createInitialGameState, Simulation } from './core/simulation';
import type { PlayerCommand } from './core/types';
import { SaveManager } from './persistence/SaveManager';
import { CameraController } from './scene/CameraController';
import { CavernRenderer } from './scene/CavernRenderer';
import { MAX_RENDERED_WAVES, WaveWebGLRenderer } from './scene/WaveWebGLRenderer';
import { HUDController } from './ui/HUDController';

const MAX_STEPS_PER_FRAME = 5;
const HUD_UPDATE_INTERVAL_SEC = 0.1;
const AUTOSAVE_INTERVAL_SEC = 30.0;
const BELL_HIT_RADIUS_WORLD = 78;
const DRAG_THRESHOLD_PX = 8;

const content = loadContentDB();
const worldW = content.constants.world.width;
const chamberH = content.constants.world.chamberHeight;

const saved = SaveManager.load();
const initialSettings = SaveManager.loadSettings();
let simulation = new Simulation(content, saved?.state ?? createInitialGameState(content, 1n));
const audio = new WebAudioEngine();
const camera = new CameraController(worldW, chamberH);
camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);

const stageEl = document.getElementById('cavern-stage') as HTMLElement;
const waveCanvas = document.getElementById('wave-canvas') as HTMLCanvasElement;
const cavernCanvas = document.getElementById('cavern-canvas') as HTMLCanvasElement;

const waveRenderer = new WaveWebGLRenderer(waveCanvas, worldW, chamberH);
const cavernRenderer = new CavernRenderer(cavernCanvas, worldW, chamberH);
cavernRenderer.setReduceMotion(initialSettings.reduceMotion);

const pendingCommands: PlayerCommand[] = [];
let accumulator = 0;
let hudAccumulator = 0;
let autosaveAccumulator = 0;
let lastFrameTime = performance.now();
let canvasPixelW = 390;
let canvasPixelH = 700;
let reduceMotion = initialSettings.reduceMotion;

const hud = new HUDController(
  {
    onBuyUpgrade: (upgradeID, count) => {
      audio.unlock();
      pendingCommands.push({ type: 'buy', upgradeID, count });
    },
    onRetuneBell: (bellID, pitch) => {
      audio.unlock();
      pendingCommands.push({ type: 'retune', bellID, pitch });
    },
    onSetMiteRoles: (climbers, scrapers) => {
      const total = simulation.snapshot.mites.length;
      pendingCommands.push({
        type: 'setRoles',
        carrier: Math.max(0, total - climbers - scrapers),
        climber: climbers,
        scraper: scrapers
      });
    },
    onTogglePrismWall: (side) => {
      pendingCommands.push({ type: 'togglePrismWall', side });
    },
    onSetStrikerOffset: (offset) => {
      pendingCommands.push({ type: 'setStrikerOffset', offset });
    },
    onConfigurePylon: (id, delay, pitch) => {
      pendingCommands.push({ type: 'configurePylon', id, delay, pitch });
    },
    onFocusWorldY: (y) => {
      camera.panToWorldY(y, reduceMotion);
    },
    onFocusPylon: (id) => {
      const pylon = simulation.snapshot.pylons.find((p) => p.id === id);
      if (pylon) {
        camera.panToWorldY(pylon.position.y, reduceMotion);
      }
    },
    onSetSmeltRecipe: (pitchA, pitchB) => {
      pendingCommands.push({ type: 'setSmeltRecipe', pitchA, pitchB });
    },
    onQueueSmelt: (count) => {
      audio.unlock();
      pendingCommands.push({ type: 'queueSmelt', count });
    },
    onSetAutoSmelt: (enabled) => {
      pendingCommands.push({ type: 'setAutoSmelt', enabled });
    },
    onToggleLoomCell: (bellID, step, accentOnly) => {
      audio.unlock();
      pendingCommands.push({ type: 'toggleLoomCell', bellID, step, accentOnly });
    },
    onLoadPealPreset: (presetIndex) => {
      pendingCommands.push({ type: 'loadPealPreset', presetIndex });
    },
    onSavePealSlot: (slotIndex) => {
      pendingCommands.push({ type: 'savePealSlot', slotIndex });
    },
    onLoadPealSlot: (slotIndex) => {
      pendingCommands.push({ type: 'loadPealSlot', slotIndex });
    },
    onToggleLoom: (enabled) => {
      pendingCommands.push({ type: 'toggleLoom', enabled });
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
      reduceMotion = settings.reduceMotion;
      cavernRenderer.setReduceMotion(settings.reduceMotion);
      hud.update(simulation);
    },
    onExportCode: () => SaveManager.exportBase64(simulation.snapshot),
    onImportCode: (code) => {
      const imported = SaveManager.importBase64(code);
      if (!imported) return false;
      simulation = new Simulation(content, imported);
      camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
      camera.snapToBell(true);
      SaveManager.save(simulation.snapshot);
      hud.update(simulation);
      return true;
    },
    onResetProgress: () => {
      simulation = new Simulation(content, createInitialGameState(content, 1n));
      camera.setUnlockedChambers(1);
      camera.snapToBell(true);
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
  camera.setViewportPixels(canvasPixelW, canvasPixelH);
}

resizeCanvases();
window.addEventListener('resize', resizeCanvases);
const resizeObserver = new ResizeObserver(resizeCanvases);
resizeObserver.observe(stageEl);

// Multi-touch / pointer gesture state: bell tap, Pylon drag, vertical pan, pinch zoom, double-tap snap
const activePointers = new Map<number, { x: number; y: number }>();
let pinchStartDist = 0;
let pinchStartZoom = 1;
let dragState:
  | null
  | {
      pointerId: number;
      startX: number;
      startY: number;
      lastY: number;
      moved: boolean;
      draggingPylonID: number | null;
      startedOnBell: boolean;
    } = null;
let lastEmptyTapMs = 0;

cavernCanvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  cavernCanvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    pinchStartZoom = camera.currentZoom;
    dragState = null;
    cavernRenderer.setPylonDragPreview(null);
    return;
  }

  const rect = cavernCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const world = camera.screenToWorld(e.clientX, e.clientY, rect);

  const bellX = content.constants.world.bellX;
  const bellY = 30;
  const onBell =
    Math.abs(world.x - bellX) <= BELL_HIT_RADIUS_WORLD &&
    Math.abs(world.y - bellY) <= BELL_HIT_RADIUS_WORLD;

  if (onBell) {
    // Zero-frame bell tap latency on iPhone Safari
    const dullMult =
      simulation.snapshot.retuneDullRemaining > 0
        ? content.constants.tuning.retuneDullMultiplier
        : 1.0;
    const effectiveA0 =
      simulation.stats.value('bell.great.a0') * simulation.pileDampeningFactor * dullMult;
    audio.playStrikeImmediately(simulation.snapshot.greatBellPitch, effectiveA0);
    cavernRenderer.triggerBellRecoil(false);
    pendingCommands.push({ type: 'strike', bellID: 0 });
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      moved: false,
      draggingPylonID: null,
      startedOnBell: true
    };
    return;
  }

  const hitSecBellID = cavernRenderer.hitTestSecondaryBell(world.x, world.y, simulation);
  if (hitSecBellID !== null) {
    cavernRenderer.triggerSecondaryBellRecoil(hitSecBellID);
    pendingCommands.push({ type: 'strike', bellID: hitSecBellID });
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      moved: false,
      draggingPylonID: null,
      startedOnBell: true
    };
    return;
  }

  const hitPylonID = cavernRenderer.hitTestPylon(world.x, world.y, simulation);
  dragState = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    lastY: e.clientY,
    moved: false,
    draggingPylonID: hitPylonID,
    startedOnBell: false
  };
});

cavernCanvas.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2 && pinchStartDist > 10) {
    const pts = [...activePointers.values()];
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    camera.setZoom(pinchStartZoom * (dist / pinchStartDist));
    return;
  }

  if (!dragState || dragState.pointerId !== e.pointerId || dragState.startedOnBell) return;
  const rect = cavernCanvas.getBoundingClientRect();
  if (rect.height <= 0) return;

  const totalDist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
  if (totalDist >= DRAG_THRESHOLD_PX) {
    dragState.moved = true;
  }

  if (dragState.moved) {
    if (dragState.draggingPylonID !== null) {
      const world = camera.screenToWorld(e.clientX, e.clientY, rect);
      const valid = isValidPylonPosition(
        world,
        dragState.draggingPylonID,
        simulation.snapshot,
        content
      );
      cavernRenderer.setPylonDragPreview({
        pylonID: dragState.draggingPylonID,
        position: world,
        valid
      });
    } else {
      const dyPx = e.clientY - dragState.lastY;
      const vp = camera.getViewport();
      const deltaWorldY = (dyPx / rect.height) * vp.height;
      camera.panByWorldDeltaY(deltaWorldY);
    }
  }
  dragState.lastY = e.clientY;
});

function finishPointer(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  if (!dragState || dragState.pointerId !== e.pointerId) return;

  const rect = cavernCanvas.getBoundingClientRect();
  const world = camera.screenToWorld(e.clientX, e.clientY, rect);

  if (dragState.draggingPylonID !== null) {
    if (dragState.moved) {
      pendingCommands.push({
        type: 'placePylon',
        id: dragState.draggingPylonID,
        at: world
      });
      cavernRenderer.setPylonDragPreview(null);
    } else {
      hud.openPylonPopover(dragState.draggingPylonID, simulation);
    }
  } else if (!dragState.moved && !dragState.startedOnBell) {
    const tappedStructure = cavernRenderer.hitTestStructure(world.x, world.y, simulation);
    if (tappedStructure) {
      hud.openStructure(tappedStructure);
      hud.update(simulation);
    } else {
      hud.closePylonPopover();
      const now = performance.now();
      if (now - lastEmptyTapMs < 320) {
        camera.snapToBell(reduceMotion);
        lastEmptyTapMs = 0;
      } else {
        lastEmptyTapMs = now;
      }
    }
  }

  dragState = null;
}

cavernCanvas.addEventListener('pointerup', finishPointer);
cavernCanvas.addEventListener('pointercancel', finishPointer);

// Desktop trackpad / scroll wheel pan & Ctrl/Cmd zoom
cavernCanvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      camera.setZoom(camera.currentZoom * (1 - e.deltaY * 0.002));
    } else {
      camera.panByWorldDeltaY(-e.deltaY * 0.65);
    }
  },
  { passive: false }
);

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
        if (ev.id === 'discovery.seal1_broken') {
          camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
          if (!reduceMotion) camera.panToWorldY(1050);
        } else if (ev.id === 'discovery.seal2_broken') {
          camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
          if (!reduceMotion) camera.panToWorldY(1750);
        } else if (ev.id === 'discovery.seal3_broken') {
          camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
          if (!reduceMotion) camera.panToWorldY(2450);
        } else if (ev.id === 'discovery.seal4_broken') {
          camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
          if (!reduceMotion) camera.panToWorldY(3150);
        }
      }
    }
    accumulator -= fixedDT;
    steps += 1;
  }

  if (steps === MAX_STEPS_PER_FRAME && accumulator > fixedDT) {
    accumulator = 0;
  }

  camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
  camera.update(dtFrame);
  audio.updateHum(simulation.snapshot.humLevel, simulation.snapshot.crescendoRemaining > 0);
  cavernRenderer.setSelectedPylonID(hud.selectedPylonID);

  if (discoveryTriggered) {
    SaveManager.save(simulation.snapshot);
    hud.update(simulation);
  }

  const interpFraction = Math.min(Math.max(accumulator / fixedDT, 0), 1);
  const viewport = camera.getViewport();
  const topWaves = simulation.topWavesForRendering(MAX_RENDERED_WAVES);
  waveRenderer.render(
    topWaves,
    simulation.stats.value('wall.reflectivity'),
    simulation.snapshot.prismWalls,
    simulation.snapshot.unlockedChambers,
    viewport,
    simulation.snapshot.tick,
    interpFraction
  );
  cavernRenderer.render(
    simulation,
    viewport,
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
