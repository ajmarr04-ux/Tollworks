import './styles.css';
import { WebAudioEngine } from './audio/WebAudioEngine';
import { WebHaptics } from './audio/WebHaptics';
import { loadContentDB } from './core/content';
import { isValidPylonPosition } from './core/pylonSystem';
import { createInitialGameState, Simulation } from './core/simulation';
import { canTriggerHoldToRingTrueStrike } from './core/strikerSystem';
import type { PlayerCommand } from './core/types';
import { SaveManager, type UserSettings } from './persistence/SaveManager';
import { CameraController } from './scene/CameraController';
import { CavernRenderer } from './scene/CavernRenderer';
import { MAX_RENDERED_WAVES, WaveWebGLRenderer } from './scene/WaveWebGLRenderer';
import { HUDController } from './ui/HUDController';

const MAX_STEPS_PER_FRAME = 5;
const HUD_UPDATE_INTERVAL_SEC = 0.1;
const AUTOSAVE_INTERVAL_SEC = 30.0;
const BATTERY_SAVER_RENDER_INTERVAL_SEC = 1 / 30;
const HOLD_PRE_STRIKER_INTERVAL_SEC = 0.55;
const BELL_HIT_RADIUS_WORLD = 78;
const DRAG_THRESHOLD_PX = 8;

const content = loadContentDB();
const worldW = content.constants.world.width;
const chamberH = content.constants.world.chamberHeight;

const saved = SaveManager.load();
const initialSettings = SaveManager.loadSettings();
let currentSettings: UserSettings = { ...initialSettings };
let simulation = new Simulation(content, saved?.state ?? createInitialGameState(content, 1n));
const audio = new WebAudioEngine();
const haptics = new WebHaptics();
const camera = new CameraController(worldW, chamberH);
camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
camera.setLidBroken(simulation.snapshot.lidBroken);

const stageEl = document.getElementById('cavern-stage') as HTMLElement;
const waveCanvas = document.getElementById('wave-canvas') as HTMLCanvasElement;
const cavernCanvas = document.getElementById('cavern-canvas') as HTMLCanvasElement;

const waveRenderer = new WaveWebGLRenderer(waveCanvas, worldW, chamberH);
const cavernRenderer = new CavernRenderer(cavernCanvas, worldW, chamberH);

function applySettings(settings: UserSettings): void {
  currentSettings = { ...settings };
  reduceMotion = settings.reduceMotion;
  audio.isEnabled = settings.soundEnabled;
  audio.setStrikerTickEnabled(settings.strikerTickEnabled);
  haptics.isEnabled = settings.hapticsEnabled;
  haptics.setStrikerBeatEnabled(settings.strikerTickEnabled);
  waveRenderer.setHighContrast(settings.highContrastRings);
  cavernRenderer.setReduceMotion(settings.reduceMotion);
  cavernRenderer.setShowDamageNumbers(settings.showDamageNumbers);
  cavernRenderer.setScientificNotation(settings.scientificNotation);
  cavernRenderer.setHoldToRing(settings.holdToRing, holdToRingPointerId !== null);
}

const pendingCommands: PlayerCommand[] = [];
let accumulator = 0;
let hudAccumulator = 0;
let autosaveAccumulator = 0;
let renderAccumulator = 0;
let holdPreStrikerAccumulator = 0;
let holdToRingPointerId: number | null = null;
let lastFrameTime = performance.now();
let hiddenAtMs: number | null = null;
let canvasPixelW = 390;
let canvasPixelH = 700;
let reduceMotion = initialSettings.reduceMotion;

applySettings(initialSettings);

function fireGreatBellWithFeedback(): void {
  const dullMult =
    simulation.snapshot.retuneDullRemaining > 0
      ? content.constants.tuning.retuneDullMultiplier
      : 1.0;
  const effectiveA0 =
    simulation.stats.value('bell.great.a0') * simulation.pileDampeningFactor * dullMult;
  audio.playStrikeImmediately(simulation.snapshot.greatBellPitch, effectiveA0);
  haptics.playStrike(effectiveA0, false);
  cavernRenderer.triggerBellRecoil(false);
  pendingCommands.push({ type: 'strike', bellID: 0 });
}

const hud = new HUDController(
  {
    onBuyUpgrade: (upgradeID, count) => {
      audio.unlock();
      pendingCommands.push({ type: 'buy', upgradeID, count });
      cavernRenderer.triggerUpgradeFeedback(upgradeID, simulation);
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
    onRecast: (variant) => {
      audio.unlock();
      // Spec Section 11: auto-save immediately before a Recast
      SaveManager.save(simulation.snapshot);
      pendingCommands.push({ type: 'recast', variant });
    },
    onHighlightSystem: (tag) => {
      cavernRenderer.highlightSystem(tag);
    },
    onToggleSound: () => {
      audio.unlock();
      audio.isEnabled = !audio.isEnabled;
      currentSettings.soundEnabled = audio.isEnabled;
      return audio.isEnabled;
    },
    onSettingsChanged: (settings) => {
      applySettings(settings);
      hud.update(simulation);
    },
    onExportCode: () => SaveManager.exportBase64(simulation.snapshot),
    onImportCode: (code) => {
      const imported = SaveManager.importBase64(code);
      if (!imported) return false;
      simulation = new Simulation(content, imported);
      camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
      camera.setLidBroken(simulation.snapshot.lidBroken);
      camera.snapToBell(true);
      SaveManager.save(simulation.snapshot);
      hud.update(simulation);
      return true;
    },
    onCopyDiagnostics: () => SaveManager.buildDiagnostics(simulation.snapshot, currentSettings),
    onOfflineCollect: () => {
      audio.playOfflineChord();
    },
    onResetProgress: () => {
      simulation = new Simulation(content, createInitialGameState(content, 1n));
      camera.setUnlockedChambers(1);
      camera.setLidBroken(false);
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

  // Spec §9 ("Hold to ring"): holding anywhere in the lower 25% triggers True Strike on every beat
  const relY = (e.clientY - rect.top) / rect.height;
  if (currentSettings.holdToRing && relY >= 0.75) {
    holdToRingPointerId = e.pointerId;
    holdPreStrikerAccumulator = HOLD_PRE_STRIKER_INTERVAL_SEC;
    cavernRenderer.setHoldToRing(true, true);
    if (!simulation.stats.isUnlocked('feature.striker')) {
      fireGreatBellWithFeedback();
      holdPreStrikerAccumulator = 0;
    }
    return;
  }

  const world = camera.screenToWorld(e.clientX, e.clientY, rect);

  const bellX = content.constants.world.bellX;
  const bellY = 30;
  const onBell =
    Math.abs(world.x - bellX) <= BELL_HIT_RADIUS_WORLD &&
    Math.abs(world.y - bellY) <= BELL_HIT_RADIUS_WORLD;

  if (onBell) {
    // Zero-frame bell tap latency on iPhone Safari
    fireGreatBellWithFeedback();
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
  if (holdToRingPointerId === e.pointerId) {
    holdToRingPointerId = null;
    cavernRenderer.setHoldToRing(currentSettings.holdToRing, false);
    return;
  }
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

// Apply offline progress on initial launch if returning after >= 60s away (Spec Section 11)
if (saved && saved.savedAtMs > 0) {
  const awaySec = (Date.now() - saved.savedAtMs) / 1000;
  if (awaySec >= 60) {
    const report = simulation.applyOfflineElapsed(awaySec);
    if (report.totalShards > 0) {
      SaveManager.save(simulation.snapshot);
      hud.showOfflineCard(report);
    }
  }
}

// Auto-save on tab hide / app backgrounding and run offline catch-up on return
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAtMs = Date.now();
    SaveManager.save(simulation.snapshot);
  } else {
    lastFrameTime = performance.now();
    if (hiddenAtMs !== null) {
      const awaySec = (Date.now() - hiddenAtMs) / 1000;
      hiddenAtMs = null;
      if (awaySec >= 60) {
        const report = simulation.applyOfflineElapsed(awaySec);
        if (report.totalShards > 0) {
          SaveManager.save(simulation.snapshot);
          hud.showOfflineCard(report);
          hud.update(simulation);
        }
      }
    }
  }
});
window.addEventListener('pagehide', () => {
  SaveManager.save(simulation.snapshot);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (hud.closeActiveOverlay()) {
      e.preventDefault();
    }
    return;
  }
  if (e.key === ' ' || e.key === 'Enter') {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || hud.hasOpenModal) return;
    e.preventDefault();
    audio.unlock();
    fireGreatBellWithFeedback();
  }
});

hud.update(simulation);

function frame(now: number): void {
  const dtFrame = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.1);
  lastFrameTime = now;

  accumulator += dtFrame;
  hudAccumulator += dtFrame;
  autosaveAccumulator += dtFrame;
  renderAccumulator += dtFrame;

  const fixedDT = Simulation.fixedDeltaTime;
  let steps = 0;
  let discoveryTriggered = false;

  while (accumulator >= fixedDT && steps < MAX_STEPS_PER_FRAME) {
    // Spec §9 ("Hold to ring"): fire guaranteed True Strike on every Striker beat while holding
    if (holdToRingPointerId !== null && currentSettings.holdToRing) {
      if (simulation.stats.isUnlocked('feature.striker')) {
        if (canTriggerHoldToRingTrueStrike(simulation.snapshot, simulation.stats)) {
          pendingCommands.push({ type: 'strike', bellID: 0 });
        }
      } else {
        holdPreStrikerAccumulator += fixedDT;
        if (holdPreStrikerAccumulator >= HOLD_PRE_STRIKER_INTERVAL_SEC) {
          holdPreStrikerAccumulator = 0;
          pendingCommands.push({ type: 'strike', bellID: 0 });
        }
      }
    }

    const cmds = pendingCommands.splice(0, pendingCommands.length);
    const events = simulation.step(cmds);
    for (const ev of events) {
      audio.handleEvent(ev);
      haptics.handleEvent(ev);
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
        } else if (ev.id === 'discovery.seal5_broken') {
          camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
          if (!reduceMotion) camera.panToWorldY(3900);
        }
      } else if (ev.type === 'lidBroken') {
        discoveryTriggered = true;
        camera.panToDaylight(reduceMotion);
        hud.showEndingOverlay(simulation, () => {
          camera.snapToBell(reduceMotion);
          hud.openStructure('font');
        });
      } else if (ev.type === 'recastCompleted') {
        discoveryTriggered = true;
        camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
        camera.setLidBroken(false);
        camera.snapToBell(reduceMotion);
        hud.closeSheet();
      }
    }
    accumulator -= fixedDT;
    steps += 1;
  }

  if (steps === MAX_STEPS_PER_FRAME && accumulator > fixedDT) {
    accumulator = 0;
  }

  camera.setUnlockedChambers(simulation.snapshot.unlockedChambers);
  camera.setLidBroken(simulation.snapshot.lidBroken);
  camera.update(dtFrame);
  audio.updateHum(
    simulation.snapshot.humLevel,
    simulation.snapshot.crescendoRemaining > 0,
    simulation.snapshot.unlockedChambers
  );
  cavernRenderer.setSelectedPylonID(hud.selectedPylonID);

  if (discoveryTriggered) {
    SaveManager.save(simulation.snapshot);
    hud.update(simulation);
  }

  // Spec §10: Battery saver caps rendering at 30 fps while keeping simulation at 60 Hz
  const shouldRender =
    !currentSettings.batterySaver || renderAccumulator >= BATTERY_SAVER_RENDER_INTERVAL_SEC;
  if (shouldRender) {
    const renderDT = currentSettings.batterySaver ? renderAccumulator : dtFrame;
    renderAccumulator = 0;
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
      renderDT,
      interpFraction * fixedDT,
      canvasPixelW,
      canvasPixelH
    );
  }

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

// Register offline-first PWA Service Worker (M6 Ship)
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
