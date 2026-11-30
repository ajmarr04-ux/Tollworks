import { MAX_IMPLEMENTED_CHAMBER, sealSocketID } from '../core/crystalSystem';
import { formatNumber } from '../core/numberFormat';
import { getUnlockedLedges } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { CrystalState, GameEvent, Pitch } from '../core/types';
import type { CameraViewport } from './CameraController';
import { CrystalRenderer, type CrystalFlashEntry } from './CrystalRenderer';
import { EntityRenderer, type PylonDragPreview } from './EntityRenderer';
import { EnvironmentRenderer } from './EnvironmentRenderer';
import { ParticleSystem } from './ParticleSystem';
import { PITCH_HEX, ProceduralTextures } from './ProceduralTextures';
import {
  createVisualUpgradeState,
  updateVisualUpgradeState,
  type VisualUpgradeState
} from './UpgradeVisuals';

export type { PylonDragPreview } from './EntityRenderer';

interface FloatingGlyph {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  duration: number;
  scale: number;
}

interface SystemHighlight {
  tag: string;
  remaining: number;
  duration: number;
}

/**
 * Orchestrates the Retina 2D procedural cavern renderer across Chambers 1-6:
 * - Startup-cached ProceduralTextures (basalt, masonry, hammered bronze, velvet moss, glow stamps)
 * - EnvironmentRenderer (chamber arches, mineral veins, chiseled walls, ledges, chutes, god-rays)
 * - CrystalRenderer (all 5 pitch silhouettes, faceted shading, Mirror/Hollow/Armored, Seals, Lid)
 * - EntityRenderer (hammered-bronze bells, 9 architectural structures, Pylons, Mites, shards, moss)
 * - ParticleSystem (pooled zero-GC splinters, sparks, chute glints, shockwave rings)
 */
export class CavernRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private readonly textures: ProceduralTextures;
  private readonly envRenderer: EnvironmentRenderer;
  private readonly crystalRenderer: CrystalRenderer;
  private readonly entityRenderer: EntityRenderer;
  private readonly particles: ParticleSystem;
  private readonly visuals: VisualUpgradeState = createVisualUpgradeState();

  private readonly crystalFlashes = new Map<number, CrystalFlashEntry>();
  private readonly pylonFlashes = new Map<number, number>();
  private readonly secondaryBellRecoils = new Map<number, number>();
  private glyphs: FloatingGlyph[] = [];
  private highlight: SystemHighlight | null = null;
  private dragPreview: PylonDragPreview | null = null;
  private selectedPylonID: number | null = null;
  private bellRecoil = 0;
  private bellTrueFlash = 0;
  private tremorFlash = 0;
  private chuteFlash = 0;
  private sealStageFlash = 0;
  private crescendoPulse = 0;
  private elapsedSec = 0;
  private reduceMotion = false;
  private showDamageNumbers = false;
  private scientificNotation = false;
  private holdToRingEnabled = false;
  private holdToRingActive = false;

  constructor(canvas: HTMLCanvasElement, worldWidth: number, chamberHeight: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.worldWidth = worldWidth;
    this.chamberHeight = chamberHeight;

    this.textures = new ProceduralTextures(ctx);
    this.envRenderer = new EnvironmentRenderer(worldWidth, chamberHeight, this.textures);
    this.crystalRenderer = new CrystalRenderer(worldWidth, chamberHeight, this.textures);
    this.entityRenderer = new EntityRenderer(worldWidth, this.textures);
    this.particles = new ParticleSystem();
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  setShowDamageNumbers(value: boolean): void {
    this.showDamageNumbers = value;
  }

  setScientificNotation(value: boolean): void {
    this.scientificNotation = value;
  }

  setHoldToRing(enabled: boolean, active: boolean): void {
    this.holdToRingEnabled = enabled;
    this.holdToRingActive = active;
  }

  setPylonDragPreview(preview: PylonDragPreview | null): void {
    this.dragPreview = preview;
  }

  setSelectedPylonID(id: number | null): void {
    this.selectedPylonID = id;
  }

  highlightSystem(tag: string): void {
    this.highlight = { tag, remaining: 1.5, duration: 1.5 };
  }

  triggerBellRecoil(isTrueStrike: boolean): void {
    this.bellRecoil = this.reduceMotion ? 0 : isTrueStrike ? 1.0 : 0.7;
    if (isTrueStrike) this.bellTrueFlash = 1.0;
    this.tremorFlash = 1.0;
  }

  triggerSecondaryBellRecoil(bellID: number): void {
    this.secondaryBellRecoils.set(bellID, 1.0);
  }

  /** Emits a brief forge-gold shimmer burst on the object transformed by a purchased upgrade. */
  triggerUpgradeFeedback(upgradeID: string, sim: Simulation): void {
    const bellX = sim.content.constants.world.bellX;
    let fx = bellX;
    let fy = 30;
    let pitch: Pitch = 'amber';

    if (upgradeID.startsWith('bell.') || upgradeID === 'tuning.broad_mouth') {
      fx = bellX;
      fy = 30;
      this.bellTrueFlash = Math.max(this.bellTrueFlash, 0.75);
    } else if (upgradeID.startsWith('mite.')) {
      fx = 88;
      fy = 16;
    } else if (upgradeID.startsWith('striker.')) {
      fx = 278;
      fy = 30;
    } else if (upgradeID.startsWith('polish.')) {
      fx = 14;
      fy = 325;
      pitch = 'quartz';
    } else if (upgradeID.startsWith('tuning.')) {
      fx = 58;
      fy = 760;
    } else if (upgradeID.startsWith('listening.')) {
      fx = 332;
      fy = 760;
    } else if (upgradeID.startsWith('pylon.')) {
      pitch = 'cobalt';
      const firstPylon = sim.snapshot.pylons[0];
      fx = firstPylon ? firstPylon.position.x : 58;
      fy = firstPylon ? firstPylon.position.y : 1460;
    } else if (upgradeID.startsWith('scraper.')) {
      pitch = 'verdigris';
      fx = 58;
      fy = 2160;
    } else if (upgradeID.startsWith('forge.')) {
      fx = 332;
      fy = 2160;
    } else {
      fx = bellX;
      fy = 20;
      pitch = 'sky';
    }

    this.particles.spawnRing(fx, fy, pitch, 0.36, 42, false);
    this.particles.spawnBellSparks(fx, fy, pitch, false, this.reduceMotion);
  }

  hitTestPylon(worldX: number, worldY: number, sim: Simulation): number | null {
    for (const p of sim.snapshot.pylons) {
      if (Math.hypot(worldX - p.position.x, worldY - p.position.y) <= 26) {
        return p.id;
      }
    }
    return null;
  }

  hitTestSecondaryBell(worldX: number, worldY: number, sim: Simulation): number | null {
    for (const b of sim.snapshot.secondaryBells) {
      if (Math.hypot(worldX - b.position.x, worldY - (b.position.y + 18)) <= 28) {
        return b.id;
      }
    }
    return null;
  }

  /** Returns a structure ID if the tap hit an in-world fixture. */
  hitTestStructure(worldX: number, worldY: number, sim: Simulation): string | null {
    const unlocked = sim.snapshot.unlockedDiscoveries;
    if (unlocked.includes('discovery.mite_burrow') && Math.hypot(worldX - 88, worldY - 14) <= 24) {
      return 'mite_burrow';
    }
    if (unlocked.includes('discovery.striker_arm') && Math.hypot(worldX - 278, worldY - 34) <= 24) {
      return 'striker_arm';
    }
    if (unlocked.includes('discovery.polishing_rig') && Math.hypot(worldX - 16, worldY - 325) <= 24) {
      return 'polishing_rig';
    }
    if (unlocked.includes('discovery.seal1_broken')) {
      if (Math.hypot(worldX - 58, worldY - 760) <= 26) return 'tuning_hall';
      if (Math.hypot(worldX - 332, worldY - 760) <= 26) return 'listening_post';
    }
    if (unlocked.includes('discovery.seal2_broken')) {
      if (Math.hypot(worldX - 58, worldY - 1460) <= 26) return 'pylon_workshop';
    }
    if (unlocked.includes('discovery.first_moss')) {
      if (Math.hypot(worldX - 58, worldY - 2160) <= 26) return 'scraper_den';
    }
    if (unlocked.includes('discovery.seal3_broken')) {
      if (Math.hypot(worldX - 332, worldY - 2160) <= 26) return 'forge';
    }
    return null;
  }

  handleEvent(event: GameEvent, sim: Simulation): void {
    switch (event.type) {
      case 'crystalHit': {
        const prev = this.crystalFlashes.get(event.crystalID);
        this.crystalFlashes.set(event.crystalID, {
          intensity: 1.0,
          k: Math.max(prev?.k ?? 1, event.k)
        });
        if (event.k >= 2 || this.showDamageNumbers) {
          const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
          if (crystal) {
            if (event.k >= 2) {
              this.spawnInterferenceGlyph(crystal, event.k);
            }
            if (this.showDamageNumbers && event.strain >= 1 && this.glyphs.length < 48) {
              const offsetX =
                crystal.kind === 'seal' ? 0 : crystal.position.x < this.worldWidth * 0.5 ? 20 : -20;
              this.spawnHintGlyph(
                crystal.position.x + offsetX,
                crystal.position.y - 10,
                `-${formatNumber(event.strain, this.scientificNotation)}`,
                PITCH_HEX[crystal.pitch]
              );
            }
          }
        }
        break;
      }
      case 'crystalFractured': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          this.particles.spawnCrystalShatter(
            crystal.position.x,
            crystal.position.y,
            event.pitch,
            event.k,
            this.reduceMotion
          );
        }
        break;
      }
      case 'mirrorReflected': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          this.crystalFlashes.set(event.crystalID, { intensity: 0.85, k: 2 });
          this.particles.spawnRing(crystal.position.x, crystal.position.y, event.pitch, 0.24, 30, false);
        }
        break;
      }
      case 'pylonRelayed': {
        this.pylonFlashes.set(event.pylonID, 1.0);
        break;
      }
      case 'crystalBlocked': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          const offsetX = crystal.position.x < this.worldWidth * 0.5 ? 28 : -28;
          this.spawnHintGlyph(
            crystal.position.x + offsetX,
            crystal.position.y + 18,
            `needs ×${event.requiredK}`,
            '#A46BF2'
          );
        }
        break;
      }
      case 'hollowBurst': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          this.particles.spawnRing(crystal.position.x, crystal.position.y, 'verdigris', 0.58, 124, true);
        }
        break;
      }
      case 'waveSpawned': {
        if (event.wave.sourceKind === 'secondaryBell') {
          const sec = sim.snapshot.secondaryBells.find(
            (b) => Math.hypot(b.position.x - event.wave.origin.x, b.position.y - event.wave.origin.y) < 4
          );
          if (sec) {
            this.triggerSecondaryBellRecoil(sec.id);
          }
        }
        break;
      }
      case 'sealBlocked': {
        const seal = sim.snapshot.crystals.find(
          (c) => c.socketID === sealSocketID(event.chamber)
        );
        if (seal) {
          this.spawnHintGlyph(
            seal.position.x,
            seal.position.y - 54,
            `needs ×${event.requiredK}`,
            '#F2A93B'
          );
        }
        break;
      }
      case 'sealStage': {
        this.sealStageFlash = 1.0;
        const seal = sim.snapshot.crystals.find(
          (c) => c.socketID === sealSocketID(event.chamber)
        );
        if (seal) {
          const nextPitch: Pitch =
            event.chamber === 1
              ? 'amber'
              : event.chamber === 2
                ? 'cobalt'
                : event.chamber === 3
                  ? 'verdigris'
                  : 'violet';
          this.particles.spawnCrystalShatter(
            seal.position.x,
            seal.position.y - 12,
            event.stage >= 5 ? nextPitch : seal.pitch,
            event.stage >= 5 ? 4 : 2,
            this.reduceMotion
          );
        }
        break;
      }
      case 'trueStrike': {
        this.triggerBellRecoil(true);
        this.particles.spawnBellSparks(
          sim.content.constants.world.bellX,
          30,
          sim.snapshot.greatBellPitch,
          true,
          this.reduceMotion
        );
        break;
      }
      case 'shardsBanked': {
        this.chuteFlash = 1.0;
        const w = sim.content.constants.world;
        this.particles.spawnChuteGlints(w.leftChuteX, (w.rightChuteX + this.worldWidth) * 0.5, this.reduceMotion);
        break;
      }
      default:
        break;
    }
  }

  private spawnHintGlyph(x: number, y: number, text: string, color: string): void {
    const recent = this.glyphs.find(
      (g) => g.text === text && Math.hypot(g.x - x, g.y - y) < 40 && g.age < 0.75
    );
    if (recent) return;
    this.glyphs.push({
      x,
      y,
      text,
      color,
      age: 0,
      duration: 1.35,
      scale: 0.95
    });
  }

  private spawnInterferenceGlyph(crystal: CrystalState, k: number): void {
    const recent = this.glyphs.find(
      (g) =>
        g.text.startsWith('×') &&
        Math.hypot(g.x - crystal.position.x, g.y - crystal.position.y) < 30 &&
        g.age < 0.14
    );
    if (recent) {
      if (k > Number(recent.text.slice(1))) {
        recent.text = `×${k}`;
        recent.scale = Math.min(1 + 0.14 * (k - 2), 1.5);
      }
      return;
    }

    const offsetX =
      crystal.kind === 'seal' ? 0 : crystal.position.x < this.worldWidth * 0.5 ? 24 : -24;
    const offsetY = crystal.kind === 'seal' ? -52 : 12;

    this.glyphs.push({
      x: crystal.position.x + offsetX,
      y: crystal.position.y + offsetY,
      text: `×${k}`,
      color: PITCH_HEX[crystal.pitch],
      age: 0,
      duration: 0.9,
      scale: Math.min(1 + 0.14 * (k - 2), 1.5)
    });
  }

  render(
    sim: Simulation,
    viewport: CameraViewport,
    dtFrame: number,
    interpDT: number,
    pixelW: number,
    pixelH: number
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, pixelW, pixelH);

    // Map camera viewport to canvas pixels with y growing upward
    const scaleX = pixelW / viewport.width;
    const scaleY = pixelH / viewport.height;
    ctx.translate(-viewport.originX * scaleX, pixelH + viewport.originY * scaleY);
    ctx.scale(scaleX, -scaleY);

    this.decayEffects(dtFrame, sim.snapshot.crescendoRemaining > 0);
    updateVisualUpgradeState(sim.snapshot.upgradeLevels, this.visuals);

    // 1. Procedural multi-chamber basalt backdrops, arches, dust motes, daylight sky
    this.envRenderer.drawBackdrops(
      ctx,
      sim,
      viewport,
      this.elapsedSec,
      this.crescendoPulse,
      this.reduceMotion
    );
    // 2. Chiseled masonry walls, ceiling dividers, prism rims, grated chutes, floor tremor
    this.envRenderer.drawWallsAndChutes(
      ctx,
      sim,
      this.visuals,
      this.elapsedSec,
      this.chuteFlash,
      this.tremorFlash,
      this.reduceMotion
    );
    // 3. Organic Damper Moss & cantilevered stone ledges
    this.entityRenderer.drawMossSegments(ctx, sim, this.elapsedSec, this.reduceMotion);
    this.envRenderer.drawLedges(ctx, sim);
    // 4. Architectural in-world structures (with visual upgrade evolution)
    this.entityRenderer.drawStructureFixtures(
      ctx,
      sim,
      this.visuals,
      this.elapsedSec,
      this.reduceMotion
    );
    // 5. Vaulted Seals & 5-band Lid
    this.crystalRenderer.drawSeals(ctx, sim, this.crystalFlashes, this.sealStageFlash);
    // 6. Stratified multi-pitch floor crystal pile
    this.entityRenderer.drawFloorHeightmap(ctx, sim);
    // 7. Faceted crystals (all 5 silhouettes + archetypes + sympathetic socket glow)
    this.crystalRenderer.drawCrystals(
      ctx,
      sim,
      this.crystalFlashes,
      this.elapsedSec,
      this.reduceMotion,
      this.visuals.sympatheticRatio
    );
    // 8. Pylons, tumbling faceted shards, shaded Mites, Font, Secondary Bells, Great Bell
    this.entityRenderer.drawPylons(
      ctx,
      sim,
      this.visuals,
      this.pylonFlashes,
      this.dragPreview,
      this.selectedPylonID,
      this.elapsedSec,
      this.reduceMotion
    );
    this.entityRenderer.drawShards(ctx, sim, interpDT);
    this.entityRenderer.drawMites(ctx, sim, this.visuals, this.elapsedSec, this.reduceMotion);
    this.entityRenderer.drawFont(ctx, sim, this.elapsedSec, this.reduceMotion);
    this.entityRenderer.drawSecondaryBells(ctx, sim, this.visuals, this.secondaryBellRecoils);
    this.entityRenderer.drawGreatBell(
      ctx,
      sim,
      this.visuals,
      this.bellRecoil,
      this.bellTrueFlash
    );
    // 9. System highlights, pooled particle VFX, and floating glyphs
    this.drawSystemHighlight(sim);
    this.particles.draw(ctx);
    this.drawGlyphs();

    ctx.restore();

    // Subtle Hold-to-ring motor accessibility indicator in the lower 25% of the stage (Spec §9)
    if (this.holdToRingEnabled) {
      const zoneY = pixelH * 0.75;
      const zoneH = pixelH - zoneY;
      ctx.save();
      ctx.fillStyle = this.holdToRingActive
        ? 'rgba(242, 169, 59, 0.14)'
        : 'rgba(237, 239, 245, 0.04)';
      ctx.fillRect(0, zoneY, pixelW, zoneH);
      ctx.strokeStyle = this.holdToRingActive
        ? 'rgba(242, 169, 59, 0.55)'
        : 'rgba(237, 239, 245, 0.16)';
      ctx.lineWidth = Math.max(1, pixelW / 320);
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, zoneY);
      ctx.lineTo(pixelW, zoneY);
      ctx.stroke();
      ctx.restore();
    }
  }

  private decayEffects(dt: number, inCrescendo: boolean): void {
    this.elapsedSec += dt;
    this.bellRecoil = Math.max(0, this.bellRecoil - dt * 5.2);
    this.bellTrueFlash = Math.max(0, this.bellTrueFlash - dt * 3.5);
    this.tremorFlash = Math.max(0, this.tremorFlash - dt * 2.5);
    this.chuteFlash = Math.max(0, this.chuteFlash - dt * 4.0);
    this.sealStageFlash = Math.max(0, this.sealStageFlash - dt * 2.4);
    this.crescendoPulse = inCrescendo ? (this.crescendoPulse + dt * 3.2) % (Math.PI * 2) : 0;

    for (const [id, entry] of this.crystalFlashes) {
      const next = entry.intensity - dt * 5.2;
      if (next <= 0) this.crystalFlashes.delete(id);
      else this.crystalFlashes.set(id, { intensity: next, k: entry.k });
    }

    for (const [id, intensity] of this.pylonFlashes) {
      const next = intensity - dt * 4.0;
      if (next <= 0) this.pylonFlashes.delete(id);
      else this.pylonFlashes.set(id, next);
    }

    for (const [id, recoil] of this.secondaryBellRecoils) {
      const next = recoil - dt * 5.2;
      if (next <= 0) this.secondaryBellRecoils.delete(id);
      else this.secondaryBellRecoils.set(id, next);
    }

    if (this.highlight) {
      this.highlight.remaining -= dt;
      if (this.highlight.remaining <= 0) this.highlight = null;
    }

    this.particles.update(dt);

    this.glyphs = this.glyphs.filter((g) => {
      g.age += dt;
      return g.age < g.duration;
    });
  }

  private drawSystemHighlight(sim: Simulation): void {
    if (!this.highlight) return;
    const ctx = this.ctx;
    const t = this.highlight.remaining / this.highlight.duration;
    const pulse = (0.5 + 0.5 * Math.sin((1 - t) * Math.PI * 6)) * Math.min(t * 2, 1);
    const alpha = 0.65 * pulse;
    const tag = this.highlight.tag;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    const totalH = maxCh * this.chamberHeight;

    ctx.save();
    ctx.strokeStyle = `rgba(242, 169, 59, ${alpha})`;
    ctx.fillStyle = `rgba(242, 169, 59, ${alpha * 0.22})`;
    ctx.lineWidth = 2.2;

    if (tag === 'piles' || tag === 'shards' || tag === 'chutes') {
      ctx.fillRect(0, 0, this.worldWidth, 34);
      ctx.strokeRect(2, 2, this.worldWidth - 4, 30);
    } else if (tag === 'ledges') {
      for (const l of getUnlockedLedges(sim.snapshot, sim.content)) {
        ctx.fillRect(l.xMin, l.y - 10, l.width, 20);
        ctx.strokeRect(l.xMin, l.y - 10, l.width, 20);
      }
    } else if (
      tag === 'great_bell' ||
      tag === 'damage' ||
      tag === 'reach' ||
      tag === 'active_play' ||
      tag === 'idle' ||
      tag === 'hum' ||
      tag === 'striker' ||
      tag === 'tuning'
    ) {
      ctx.beginPath();
      ctx.arc(sim.content.constants.world.bellX, 32, 62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (tag === 'mite_stun') {
      for (const m of sim.snapshot.mites) {
        ctx.beginPath();
        ctx.arc(m.x, m.y + 8, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (tag === 'interference' || tag === 'chains' || tag === 'resonance' || tag === 'mirrors') {
      ctx.fillRect(6, 0, 12, totalH - 16);
      ctx.fillRect(this.worldWidth - 18, 0, 12, totalH - 16);
      for (const c of sim.snapshot.crystals) {
        if (!c.isAlive || c.kind === 'seal' || c.chamberIndex > maxCh) continue;
        if (tag === 'mirrors' && c.kind !== 'mirror') continue;
        ctx.beginPath();
        ctx.arc(c.position.x, c.position.y, 24, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (tag === 'upper_chambers') {
      for (const p of sim.snapshot.pylons) {
        ctx.beginPath();
        ctx.arc(p.position.x, p.position.y, 26, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawGlyphs(): void {
    const ctx = this.ctx;
    for (const g of this.glyphs) {
      const t = g.age / g.duration;
      const rise = this.reduceMotion ? 0 : t * 24;
      const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);

      ctx.save();
      ctx.translate(g.x, g.y + rise);
      ctx.scale(1, -1);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(16 * g.scale)}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8, 11, 18, 0.82)';
      ctx.strokeText(g.text, 0, 0);
      ctx.fillStyle = g.color;
      ctx.fillText(g.text, 0, 0);
      ctx.restore();
    }
  }
}
