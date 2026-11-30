import { MAX_IMPLEMENTED_CHAMBER, sealSocketID } from '../core/crystalSystem';
import { parseMossKey } from '../core/mossSystem';
import { formatNumber } from '../core/numberFormat';
import { apertureBoundaryForPosition, isValidPylonPosition } from '../core/pylonSystem';
import { binTotalValue, getUnlockedLedges, heightmapBinHeight } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { CrystalState, GameEvent, Pitch, Vec2 } from '../core/types';
import { PITCH_ORDER } from '../core/types';
import type { CameraViewport } from './CameraController';

const PITCH_HEX: Record<Pitch, string> = {
  quartz: '#EDEFF5',
  amber: '#F2A93B',
  cobalt: '#3E6BF2',
  verdigris: '#3FBF9A',
  violet: '#A46BF2',
  sky: '#9EE4FF'
};

const PITCH_RGB_STR: Record<Pitch, string> = {
  quartz: '237, 239, 245',
  amber: '242, 169, 59',
  cobalt: '62, 107, 242',
  verdigris: '63, 191, 154',
  violet: '164, 107, 242',
  sky: '158, 228, 255'
};

interface BurstEffect {
  x: number;
  y: number;
  pitch: Pitch;
  age: number;
  duration: number;
  maxRadius: number;
}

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

export interface PylonDragPreview {
  pylonID: number;
  position: Vec2;
  valid: boolean;
}

/**
 * Retina 2D Canvas renderer for Chambers 1-5: cavern stone, apertures, ledges,
 * Prism walls, Damper Moss, distinct crystal silhouettes (Plain, Mirror, Hollow, Armored),
 * Seals 1-5 + "needs ×k" hints, floor & ledge shard piles, Carriers/Climbers/Scrapers,
 * Pylons + drag ghost preview, Secondary Bells, and Great Bell.
 */
export class CavernRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private readonly crystalFlashes = new Map<number, { intensity: number; k: number }>();
  private readonly pylonFlashes = new Map<number, number>();
  private readonly secondaryBellRecoils = new Map<number, number>();
  private bursts: BurstEffect[] = [];
  private glyphs: FloatingGlyph[] = [];
  private highlight: SystemHighlight | null = null;
  private dragPreview: PylonDragPreview | null = null;
  private selectedPylonID: number | null = null;
  private bellRecoil = 0;
  private bellTrueFlash = 0;
  private chuteFlash = 0;
  private sealStageFlash = 0;
  private crescendoPulse = 0;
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
  }

  triggerSecondaryBellRecoil(bellID: number): void {
    this.secondaryBellRecoils.set(bellID, 1.0);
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
          this.bursts.push({
            x: crystal.position.x,
            y: crystal.position.y,
            pitch: event.pitch,
            age: 0,
            duration: 0.28 + 0.04 * Math.min(event.k - 1, 3),
            maxRadius: 34 + 8 * Math.min(event.k - 1, 4)
          });
          if (event.k >= 4 && !this.reduceMotion) {
            this.bursts.push({
              x: crystal.position.x,
              y: crystal.position.y,
              pitch: event.pitch,
              age: 0,
              duration: 0.52,
              maxRadius: 110
            });
          }
        }
        break;
      }
      case 'mirrorReflected': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          this.crystalFlashes.set(event.crystalID, { intensity: 0.85, k: 2 });
          this.bursts.push({
            x: crystal.position.x,
            y: crystal.position.y,
            pitch: event.pitch,
            age: 0,
            duration: 0.22,
            maxRadius: 28
          });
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
          this.bursts.push({
            x: crystal.position.x,
            y: crystal.position.y,
            pitch: 'verdigris',
            age: 0,
            duration: 0.58,
            maxRadius: 120
          });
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
          this.bursts.push({
            x: seal.position.x,
            y: seal.position.y - 12,
            pitch: event.stage >= 5 ? nextPitch : seal.pitch,
            age: 0,
            duration: 0.65,
            maxRadius: event.stage >= 5 ? 180 : 95
          });
        }
        break;
      }
      case 'trueStrike':
        this.triggerBellRecoil(true);
        break;
      case 'shardsBanked':
        this.chuteFlash = 1.0;
        break;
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
    this.drawChamberBackdrops(sim);
    this.drawWallsAndChutes(sim);
    this.drawMossSegments(sim);
    this.drawLedges(sim);
    this.drawStructureFixtures(sim);
    this.drawSeals(sim);
    this.drawFloorHeightmap(sim);
    this.drawCrystals(sim);
    this.drawPylons(sim);
    this.drawShards(sim, interpDT);
    this.drawMites(sim);
    this.drawFont(sim);
    this.drawSecondaryBells(sim);
    this.drawGreatBell(sim);
    this.drawSystemHighlight(sim);
    this.drawBursts();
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
    this.bellRecoil = Math.max(0, this.bellRecoil - dt * 5.2);
    this.bellTrueFlash = Math.max(0, this.bellTrueFlash - dt * 3.5);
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

    this.bursts = this.bursts.filter((b) => {
      b.age += dt;
      return b.age < b.duration;
    });

    this.glyphs = this.glyphs.filter((g) => {
      g.age += dt;
      return g.age < g.duration;
    });
  }

  private drawChamberBackdrops(sim: Simulation): void {
    const ctx = this.ctx;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);

    // Subtle per-chamber depth tinting
    const tints: Record<number, string> = {
      1: 'rgba(14, 17, 22, 0.0)',
      2: 'rgba(242, 169, 59, 0.03)',
      3: 'rgba(62, 107, 242, 0.04)',
      4: 'rgba(63, 191, 154, 0.04)',
      5: 'rgba(164, 107, 242, 0.045)',
      6: 'rgba(158, 228, 255, 0.05)'
    };
    for (let ch = 1; ch <= maxCh; ch++) {
      const y0 = (ch - 1) * this.chamberHeight;
      ctx.fillStyle = tints[ch] ?? 'rgba(14, 17, 22, 0)';
      ctx.fillRect(8, y0, this.worldWidth - 16, this.chamberHeight);
    }

    // Daylight sky above the broken Lid (Spec Section 7: Ending)
    if (sim.snapshot.lidBroken) {
      const topY = MAX_IMPLEMENTED_CHAMBER * this.chamberHeight;
      const skyGrad = ctx.createLinearGradient(0, topY - 40, 0, topY + 620);
      skyGrad.addColorStop(0, 'rgba(255, 229, 176, 0.92)');
      skyGrad.addColorStop(0.45, 'rgba(158, 224, 255, 0.96)');
      skyGrad.addColorStop(1, 'rgba(72, 146, 224, 1.0)');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-100, topY - 20, this.worldWidth + 200, 680);

      // Warm sunlight shaft pouring down into Chamber 6
      const shaftGrad = ctx.createLinearGradient(0, topY, 0, topY - 480);
      shaftGrad.addColorStop(0, 'rgba(255, 244, 210, 0.32)');
      shaftGrad.addColorStop(1, 'rgba(255, 244, 210, 0)');
      ctx.fillStyle = shaftGrad;
      ctx.beginPath();
      ctx.moveTo(this.worldWidth * 0.5 - 75, topY);
      ctx.lineTo(this.worldWidth * 0.5 + 75, topY);
      ctx.lineTo(this.worldWidth * 0.5 + 150, topY - 480);
      ctx.lineTo(this.worldWidth * 0.5 - 150, topY - 480);
      ctx.closePath();
      ctx.fill();
    }

    // Crescendo ambience along the cavern interior
    if (sim.snapshot.crescendoRemaining > 0) {
      const pulse = this.reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.crescendoPulse);
      const totalH = maxCh * this.chamberHeight;
      ctx.fillStyle = `rgba(242, 169, 59, ${0.035 + 0.035 * pulse})`;
      ctx.fillRect(8, 0, this.worldWidth - 16, totalH);
    }
  }

  private drawWallsAndChutes(sim: Simulation): void {
    const ctx = this.ctx;
    const w = sim.content.constants.world;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    const totalH = maxCh * this.chamberHeight;
    const refl = sim.stats.value('wall.reflectivity');
    const prism = sim.snapshot.prismWalls;

    // Stone side walls across all unlocked chambers
    ctx.fillStyle = '#1E2530';
    ctx.fillRect(0, 0, 8, totalH);
    ctx.fillRect(this.worldWidth - 8, 0, 8, totalH);

    // Chamber ceiling dividers leaving the 120u central aperture
    const halfAp = w.apertureWidth * 0.5;
    for (let ch = 1; ch <= maxCh; ch++) {
      const ceilY = ch * this.chamberHeight - 16;
      ctx.fillStyle = '#1E2530';
      ctx.fillRect(0, ceilY, w.bellX - halfAp, 16);
      ctx.fillRect(w.bellX + halfAp, ceilY, this.worldWidth - (w.bellX + halfAp), 16);
    }

    // Inner stone rims — specular glow from Echo, prismatic tint if Prism Wall enabled
    const rimAlpha = 0.08 + refl * 0.72;
    const rimWidth = 1.2 + refl * 2.2;

    const drawRim = (x: number, isPrism: boolean) => {
      ctx.save();
      if (isPrism) {
        const grad = ctx.createLinearGradient(0, 0, 0, totalH);
        grad.addColorStop(0, `rgba(237, 239, 245, ${Math.max(rimAlpha, 0.55)})`);
        grad.addColorStop(0.5, `rgba(242, 169, 59, ${Math.max(rimAlpha, 0.72)})`);
        grad.addColorStop(1, `rgba(62, 107, 242, ${Math.max(rimAlpha, 0.75)})`);
        ctx.fillStyle = grad;
        ctx.shadowColor = '#3E6BF2';
        ctx.shadowBlur = 10;
      } else {
        if (refl > 0.01) {
          ctx.shadowColor = '#EDEFF5';
          ctx.shadowBlur = 4 + refl * 10;
        }
        ctx.fillStyle = `rgba(237, 239, 245, ${rimAlpha})`;
      }
      ctx.fillRect(x, 0, rimWidth, totalH - 16);
      ctx.restore();
    };

    drawRim(8, prism.left);
    drawRim(this.worldWidth - 8 - rimWidth, prism.right);

    // Chute recesses at x < 24 and x > 366 on floor
    const rightW = this.worldWidth - w.rightChuteX;
    ctx.fillStyle = '#07090D';
    ctx.fillRect(0, 0, w.leftChuteX, 12);
    ctx.fillRect(w.rightChuteX, 0, rightW, 12);

    ctx.strokeStyle = 'rgba(130, 150, 180, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(0.6, 0.6, w.leftChuteX - 1.2, 11.4);
    ctx.strokeRect(w.rightChuteX + 0.6, 0.6, rightW - 1.2, 11.4);

    if (this.chuteFlash > 0.01) {
      ctx.fillStyle = `rgba(237, 239, 245, ${0.42 * this.chuteFlash})`;
      ctx.fillRect(0, 0, w.leftChuteX, 20);
      ctx.fillRect(w.rightChuteX, 0, rightW, 20);
    }
  }

  private drawLedges(sim: Simulation): void {
    const ctx = this.ctx;
    const ledges = getUnlockedLedges(sim.snapshot, sim.content);
    for (const ledge of ledges) {
      // Stone shelf
      ctx.fillStyle = '#252E3C';
      ctx.fillRect(ledge.xMin, ledge.y - 8, ledge.width, 8);
      ctx.fillStyle = 'rgba(237, 239, 245, 0.22)';
      ctx.fillRect(ledge.xMin, ledge.y - 1.5, ledge.width, 1.5);

      // Stranded shard mound on ledge
      const bin = sim.snapshot.ledgePiles[ledge.id];
      if (!bin) continue;
      const total = binTotalValue(bin);
      if (total <= 0.05) continue;

      let dominantPitch: Pitch = 'amber';
      let bestVal = 0;
      for (const p of PITCH_ORDER) {
        const v = bin.values[p] ?? 0;
        if (v > bestVal) {
          bestVal = v;
          dominantPitch = p;
        }
      }

      const moundH = Math.min(4 + Math.log10(total + 1) * 9, 22);
      const cx = (ledge.xMin + ledge.xMax) * 0.5;
      ctx.beginPath();
      ctx.moveTo(ledge.xMin + 8, ledge.y);
      ctx.quadraticCurveTo(cx, ledge.y + moundH * 1.4, ledge.xMax - 8, ledge.y);
      ctx.closePath();
      ctx.fillStyle = `rgba(${PITCH_RGB_STR[dominantPitch]}, 0.82)`;
      ctx.fill();
      ctx.strokeStyle = PITCH_HEX[dominantPitch];
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  private drawStructureFixtures(sim: Simulation): void {
    const ctx = this.ctx;
    const unlocked = sim.snapshot.unlockedDiscoveries;

    // Chamber 1: Mite Burrow
    if (unlocked.includes('discovery.mite_burrow')) {
      ctx.save();
      ctx.translate(88, 0);
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = '#090C12';
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 196, 214, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 1: Striker Arm
    if (unlocked.includes('discovery.striker_arm')) {
      const built = sim.stats.isUnlocked('feature.striker');
      const swing = built ? Math.sin(sim.strikerBeatProgress * Math.PI * 2) * 0.25 : 0;
      ctx.save();
      ctx.translate(278, 30);
      ctx.rotate(swing);
      ctx.strokeStyle = built ? '#D6B070' : 'rgba(214, 176, 112, 0.38)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(-22, 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -14, 4, 0, Math.PI * 2);
      ctx.fillStyle = built ? '#F2DAA8' : 'rgba(242, 218, 168, 0.45)';
      ctx.fill();
      ctx.restore();
    }

    // Chamber 1: Polishing Rig
    if (unlocked.includes('discovery.polishing_rig')) {
      const polished = sim.stats.isUnlocked('feature.echo_order1');
      ctx.save();
      ctx.translate(10, 325);
      ctx.fillStyle = polished ? 'rgba(237, 239, 245, 0.72)' : 'rgba(237, 239, 245, 0.32)';
      ctx.fillRect(0, -14, 6, 28);
      ctx.beginPath();
      ctx.arc(6, 0, 4.5, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
      ctx.restore();
    }

    // Chamber 2: Tuning Hall (left) & Listening Post (right)
    if (unlocked.includes('discovery.seal1_broken')) {
      // Tuning Hall tuning-fork shrine
      ctx.save();
      ctx.translate(58, 760);
      ctx.strokeStyle = PITCH_HEX[sim.snapshot.greatBellPitch];
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(0, 0);
      ctx.moveTo(-7, 14);
      ctx.lineTo(-7, 2);
      ctx.quadraticCurveTo(-7, -2, 0, -2);
      ctx.quadraticCurveTo(7, -2, 7, 2);
      ctx.lineTo(7, 14);
      ctx.stroke();
      ctx.restore();

      // Listening Post dish + Hum ring
      ctx.save();
      ctx.translate(332, 760);
      const hum = sim.snapshot.humLevel;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 169, 59, ${0.12 + 0.45 * hum})`;
      ctx.fill();
      ctx.strokeStyle = hum >= 0.99 ? '#F2A93B' : 'rgba(237, 239, 245, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#F2A93B';
      ctx.fill();
      ctx.restore();
    }

    // Chamber 3: Pylon Workshop
    if (unlocked.includes('discovery.seal2_broken')) {
      ctx.save();
      ctx.translate(58, 1460);
      ctx.strokeStyle = '#3E6BF2';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, -14);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(62, 107, 242, 0.22)';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 4: Scraper Den (left) & Forge (right)
    if (unlocked.includes('discovery.first_moss')) {
      ctx.save();
      ctx.translate(58, 2160);
      ctx.fillStyle = 'rgba(63, 191, 154, 0.22)';
      ctx.strokeStyle = '#3FBF9A';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6, -4);
      ctx.lineTo(6, 4);
      ctx.moveTo(-6, 4);
      ctx.lineTo(6, -4);
      ctx.stroke();
      ctx.restore();
    }

    if (unlocked.includes('discovery.seal3_broken')) {
      const smelting = sim.snapshot.forge.smeltQueue > 0;
      ctx.save();
      ctx.translate(332, 2160);
      ctx.fillStyle = smelting ? 'rgba(242, 169, 59, 0.42)' : 'rgba(242, 169, 59, 0.16)';
      ctx.strokeStyle = smelting ? '#F2A93B' : 'rgba(242, 169, 59, 0.65)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-12, -10);
      ctx.lineTo(12, -10);
      ctx.lineTo(9, 4);
      ctx.lineTo(14, 10);
      ctx.lineTo(-14, 10);
      ctx.lineTo(-9, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawMossSegments(sim: Simulation): void {
    const segments = sim.snapshot.mossSegments;
    if (segments.length === 0) return;
    const ctx = this.ctx;
    const segH = sim.content.constants.moss.segmentHeight;

    ctx.save();
    for (const key of segments) {
      const parsed = parseMossKey(key);
      if (!parsed) continue;
      const y0 = parsed.index * segH;
      const isLeft = parsed.side === 'left';
      const x = isLeft ? 0 : this.worldWidth - 13;

      ctx.fillStyle = 'rgba(42, 92, 68, 0.82)';
      ctx.fillRect(x, y0, 13, segH);

      // Organic mossy edge blobs
      ctx.fillStyle = 'rgba(63, 191, 154, 0.42)';
      const edgeX = isLeft ? 12 : this.worldWidth - 12;
      for (let k = 0; k < 3; k++) {
        const by = y0 + (k + 0.5) * (segH / 3);
        ctx.beginPath();
        ctx.arc(edgeX, by, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawSeals(sim: Simulation): void {
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    for (let ch = 1; ch <= maxCh; ch++) {
      if (ch === 6) {
        this.drawLid(sim);
        continue;
      }
      const seal = sim.snapshot.crystals.find((c) => c.socketID === sealSocketID(ch));
      if (seal) {
        this.drawSingleSeal(sim, seal, ch);
      }
    }
  }

  private drawLid(sim: Simulation): void {
    const ctx = this.ctx;
    const state = sim.snapshot;
    const bands = state.crystals.filter((c) => c.kind === 'lid');
    if (bands.length === 0) return;

    const topY = 6 * this.chamberHeight;
    const inCrescendo = state.crescendoRemaining > 0;

    if (state.lidBroken) {
      // Open sunlit aperture at the top of the world
      const glow = ctx.createRadialGradient(
        this.worldWidth * 0.5,
        topY,
        8,
        this.worldWidth * 0.5,
        topY,
        140
      );
      glow.addColorStop(0, 'rgba(255, 248, 224, 0.72)');
      glow.addColorStop(1, 'rgba(158, 228, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.worldWidth * 0.5, topY, 140, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Solid vaulted stone slab framing the 5 pitch bands
    ctx.fillStyle = '#181E2B';
    ctx.fillRect(8, topY - 68, this.worldWidth - 16, 68);
    ctx.strokeStyle = inCrescendo ? 'rgba(242, 169, 59, 0.75)' : 'rgba(158, 228, 255, 0.25)';
    ctx.lineWidth = inCrescendo ? 2.5 : 1.5;
    ctx.strokeRect(8, topY - 68, this.worldWidth - 16, 68);

    for (const band of bands) {
      const rgb = PITCH_RGB_STR[band.pitch];
      const hpRatio = band.maxHP > 0 ? Math.max(0, Math.min(1, band.hp / band.maxHP)) : 0;
      const bw = 58;
      const bh = 44;
      const bx = band.position.x - bw * 0.5;
      const by = band.position.y - bh * 0.5;

      const flash = this.crystalFlashes.get(band.socketID)?.intensity ?? 0;

      if (!band.isAlive) {
        // Broken band glowing with incoming daylight
        ctx.fillStyle = `rgba(255, 244, 210, ${inCrescendo ? 0.65 : 0.3})`;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = `rgba(${rgb}, 0.85)`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, by, bw, bh);
      } else {
        ctx.fillStyle = `rgba(${rgb}, ${0.22 + hpRatio * 0.35 + flash * 0.35})`;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = `rgba(${rgb}, ${0.65 + flash * 0.35})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, bw, bh);

        // HP bar along bottom of band
        ctx.fillStyle = 'rgba(10, 14, 22, 0.7)';
        ctx.fillRect(bx + 4, by + 4, bw - 8, 5);
        ctx.fillStyle = PITCH_HEX[band.pitch];
        ctx.fillRect(bx + 4, by + 4, (bw - 8) * hpRatio, 5);
      }

      // Draw pitch label & x4 requirement (flip Y for upright canvas text)
      ctx.save();
      ctx.translate(band.position.x, band.position.y + 4);
      ctx.scale(1, -1);
      ctx.font = '700 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = band.isAlive ? '#F3F6FA' : '#1A2232';
      ctx.fillText(band.isAlive ? '×4' : 'OPEN', 0, 0);
      ctx.restore();
    }

    // Header caption
    ctx.save();
    ctx.translate(this.worldWidth * 0.5, topY - 78);
    ctx.scale(1, -1);
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = inCrescendo ? '#F2A93B' : '#9AA4B2';
    ctx.fillText(
      inCrescendo ? 'CRESCENDO ACTIVE — BREAK ALL 5 BANDS' : 'THE LID — REQUIRES CRESCENDO & ×4',
      0,
      0
    );
    ctx.restore();
  }

  private drawFont(sim: Simulation): void {
    const state = sim.snapshot;
    if (!state.lidBroken && state.recastCount === 0) return;
    const ctx = this.ctx;
    const x = this.worldWidth * 0.5;
    const y = 8;

    ctx.save();
    const glow = ctx.createRadialGradient(x, y + 10, 4, x, y + 10, 44);
    glow.addColorStop(0, 'rgba(158, 228, 255, 0.55)');
    glow.addColorStop(1, 'rgba(158, 228, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y + 10, 44, 0, Math.PI * 2);
    ctx.fill();

    // Carved stone basin behind/beneath the Great Bell
    ctx.fillStyle = '#1D283A';
    ctx.strokeStyle = '#9EE4FF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 38, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawSingleSeal(sim: Simulation, seal: CrystalState, chamberIndex: number): void {
    const ctx = this.ctx;
    const stage = sim.snapshot.sealStages[chamberIndex] ?? 0;
    const x = seal.position.x;
    const y = seal.position.y;
    const nextColorRGB =
      chamberIndex === 1
        ? PITCH_RGB_STR.amber
        : chamberIndex === 2
          ? PITCH_RGB_STR.cobalt
          : chamberIndex === 3
            ? PITCH_RGB_STR.verdigris
            : PITCH_RGB_STR.violet;
    const sealRGB = PITCH_RGB_STR[seal.pitch];
    const sealHex = PITCH_HEX[seal.pitch];

    ctx.save();
    ctx.translate(x, y);

    if (!seal.isAlive) {
      // Open luminous aperture
      const grad = ctx.createRadialGradient(0, 26, 8, 0, 10, 82);
      grad.addColorStop(0, `rgba(${nextColorRGB}, 0.55)`);
      grad.addColorStop(0.55, `rgba(${nextColorRGB}, 0.18)`);
      grad.addColorStop(1, `rgba(${nextColorRGB}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 10, 82, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${nextColorRGB}, 0.75)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-60, 20);
      ctx.lineTo(-60, 35);
      ctx.moveTo(60, 20);
      ctx.lineTo(60, 35);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const flashEntry = this.crystalFlashes.get(seal.socketID);
    const flash = flashEntry?.intensity ?? 0;
    const damage = seal.maxHP > 0 ? Math.min(Math.max(1 - seal.hp / seal.maxHP, 0), 1) : 0;

    const halo = ctx.createRadialGradient(0, 0, 14, 0, 0, 74);
    halo.addColorStop(0, `rgba(${sealRGB}, ${0.14 + 0.25 * flash + 0.3 * this.sealStageFlash})`);
    halo.addColorStop(1, `rgba(${sealRGB}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();

    const s = 1 + 0.04 * flash + 0.06 * this.sealStageFlash;
    ctx.scale(s, s);

    ctx.beginPath();
    ctx.moveTo(-60, 34);
    ctx.lineTo(-52, -4);
    ctx.lineTo(-26, -34);
    ctx.lineTo(0, -44);
    ctx.lineTo(26, -34);
    ctx.lineTo(52, -4);
    ctx.lineTo(60, 34);
    ctx.closePath();

    ctx.shadowColor = sealHex;
    ctx.shadowBlur = 10 + 12 * flash;
    ctx.fillStyle = `rgba(${sealRGB}, ${0.32 + 0.22 * flash})`;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = `rgba(${sealRGB}, ${0.75 + 0.25 * flash})`;
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(-26, -34);
    ctx.lineTo(-14, 16);
    ctx.lineTo(0, -44);
    ctx.lineTo(14, 16);
    ctx.lineTo(26, -34);
    ctx.strokeStyle = `rgba(${sealRGB}, 0.28)`;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Progressive crack stages
    if (stage >= 1 || damage > 0.08) {
      ctx.strokeStyle = stage >= 3 ? `rgb(${nextColorRGB})` : '#0E1116';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(0, -42);
      ctx.lineTo(-8, -14);
      ctx.lineTo(6, 4);
      if (stage >= 2) {
        ctx.moveTo(-8, -14);
        ctx.lineTo(-34, -8);
        ctx.lineTo(-44, 10);
      }
      if (stage >= 3) {
        ctx.moveTo(6, 4);
        ctx.lineTo(32, -6);
        ctx.lineTo(44, 12);
      }
      if (stage >= 4) {
        ctx.moveTo(-8, -14);
        ctx.lineTo(10, 26);
        ctx.moveTo(16, -24);
        ctx.lineTo(26, 20);
      }
      ctx.stroke();
    }

    // 5 stage pips
    const pipSpacing = 12;
    const startX = -pipSpacing * 2;
    for (let i = 0; i < 5; i++) {
      const cracked = i < stage;
      ctx.beginPath();
      ctx.arc(startX + i * pipSpacing, -54, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = cracked ? `rgb(${nextColorRGB})` : `rgba(${sealRGB}, 0.28)`;
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFloorHeightmap(sim: Simulation): void {
    const ctx = this.ctx;
    const hm = sim.snapshot.floorHeightmap;
    const sc = sim.content.constants.shards;
    if (hm.bins.length === 0) return;

    let hasPile = false;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 0; i < hm.bins.length; i++) {
      const h = Math.min(heightmapBinHeight(hm, i, sc.heightPerShardValue), sc.maxBinHeight);
      if (h > 0.05) hasPile = true;
      ctx.lineTo((i + 0.5) * hm.binWidth, h);
    }
    ctx.lineTo(this.worldWidth, 0);
    ctx.closePath();

    if (!hasPile) return;
    ctx.fillStyle = 'rgba(237, 239, 245, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  private drawCrystals(sim: Simulation): void {
    const ctx = this.ctx;
    const regrowTime = sim.content.constants.crystals.socketRegrowTime;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);

    for (const c of sim.snapshot.crystals) {
      if (c.kind === 'seal' || c.kind === 'lid') continue;
      if (c.chamberIndex > maxCh) continue;

      const arch = sim.content.crystals.archetypes.find((a) => a.kind === c.kind);
      const radius = arch?.radius ?? 18;
      const color = PITCH_HEX[c.pitch];
      const rgb = PITCH_RGB_STR[c.pitch];

      ctx.save();
      ctx.translate(c.position.x, c.position.y);

      if (c.isAlive) {
        const damage = c.maxHP > 0 ? Math.min(Math.max(1 - c.hp / c.maxHP, 0), 1) : 0;
        const flashEntry = this.crystalFlashes.get(c.socketID);
        const flash = flashEntry?.intensity ?? 0;
        const kBoost = Math.min((flashEntry?.k ?? 1) - 1, 3);
        const scale = 1 - 0.1 * damage + (0.14 + 0.05 * kBoost) * flash;
        ctx.scale(scale, scale);

        ctx.shadowColor = color;
        ctx.shadowBlur = 8 + (10 + 8 * kBoost) * flash;

        this.traceCrystalSilhouette(c.pitch, radius);
        ctx.fillStyle = `rgba(${rgb}, ${0.84 - 0.3 * damage + 0.16 * flash})`;
        ctx.fill();
        ctx.lineWidth = c.kind === 'mirror' ? 2.4 : 1.6 + 0.5 * kBoost * flash;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        // Mirror crystal specular inner prism facet
        if (c.kind === 'mirror') {
          ctx.shadowBlur = 0;
          this.traceCrystalSilhouette(c.pitch, radius * 0.52);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.fill();
        }

        // Hollow crystal inner charge gauge (Spec Section 4: capacity 6x HP)
        if (c.kind === 'hollow') {
          const cap = c.maxHP * (arch?.hollowCapacityMultiplier ?? 6.0);
          const ratio = cap > 0 ? Math.min(Math.max(c.charge / cap, 0), 1) : 0;
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.arc(0, 0, radius * 0.58, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(14, 17, 22, ${0.75 - 0.45 * ratio})`;
          ctx.fill();
          if (ratio > 0.01) {
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.52, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
            ctx.strokeStyle = '#9EF2D6';
            ctx.lineWidth = 3.0;
            ctx.stroke();
          }
        }

        // Armored crystal heavy hexagonal shield rim (requires k >= 3)
        if (c.kind === 'armored') {
          ctx.shadowBlur = 0;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const ang = (i * Math.PI) / 3 + Math.PI / 6;
            const px = Math.cos(ang) * (radius + 4);
            const py = Math.sin(ang) * (radius + 4);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = 'rgba(220, 198, 255, 0.85)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }

        if (damage > 0.15) {
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.moveTo(0, radius * 0.45);
          ctx.lineTo(-radius * 0.2, 0);
          ctx.lineTo(radius * 0.25, -radius * 0.35);
          if (damage > 0.5) {
            ctx.moveTo(-radius * 0.2, 0);
            ctx.lineTo(-radius * 0.5, -radius * 0.2);
          }
          ctx.strokeStyle = `rgba(14, 17, 22, ${0.4 + 0.55 * damage})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      } else {
        const prog = regrowTime > 0 ? Math.min(Math.max(1 - c.regrowTimer / regrowTime, 0), 1) : 0;
        ctx.scale(0.35 + 0.65 * prog, 0.35 + 0.65 * prog);
        this.traceCrystalSilhouette(c.pitch, radius);
        ctx.strokeStyle = `rgba(${rgb}, ${0.22 + 0.4 * prog})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawPylons(sim: Simulation): void {
    const ctx = this.ctx;
    const pylons = sim.snapshot.pylons;
    const radius = sim.content.constants.pylons.radius;

    for (const p of pylons) {
      const isDraggingThis = this.dragPreview?.pylonID === p.id;
      const pos = isDraggingThis && this.dragPreview ? this.dragPreview.position : p.position;
      const flash = this.pylonFlashes.get(p.id) ?? 0;
      const isSelected = this.selectedPylonID === p.id;
      const color = p.outputPitch ? PITCH_HEX[p.outputPitch] : '#3E6BF2';
      const inAperture = apertureBoundaryForPosition(pos, sim.snapshot, sim.content) !== undefined;

      ctx.save();
      ctx.translate(pos.x, pos.y);

      // Drag ghost reach ring & validity ring
      if (isDraggingThis && this.dragPreview) {
        const valid = this.dragPreview.valid;
        ctx.beginPath();
        ctx.arc(0, 0, 170, 0, Math.PI * 2);
        ctx.strokeStyle = valid ? 'rgba(62, 107, 242, 0.32)' : 'rgba(242, 92, 92, 0.45)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Aperture bypass halo
      if (inAperture) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 7, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 169, 59, 0.48)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Selection ring
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 5, 0, Math.PI * 2);
        ctx.strokeStyle = '#EDEFF5';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Pylon diamond core
      const scale = 1 + 0.16 * flash;
      ctx.scale(scale, scale);
      ctx.shadowColor = isDraggingThis && !this.dragPreview?.valid ? '#F25C5C' : color;
      ctx.shadowBlur = 10 + 10 * flash;

      ctx.beginPath();
      ctx.moveTo(0, radius);
      ctx.lineTo(radius * 0.78, 0);
      ctx.lineTo(0, -radius);
      ctx.lineTo(-radius * 0.78, 0);
      ctx.closePath();

      ctx.fillStyle =
        isDraggingThis && !this.dragPreview?.valid
          ? 'rgba(242, 92, 92, 0.55)'
          : p.pendingEmissions.length > 0
            ? 'rgba(255, 255, 255, 0.85)'
            : 'rgba(22, 30, 44, 0.9)';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = isDraggingThis && !this.dragPreview?.valid ? '#F25C5C' : color;
      ctx.stroke();

      // Inner dot
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.restore();
    }
  }

  private drawShards(sim: Simulation, interpDT: number): void {
    const ctx = this.ctx;
    for (const s of sim.airborneShards) {
      const x = s.position.x + s.velocity.x * interpDT;
      const y = Math.max(0, s.position.y + s.velocity.y * interpDT);
      const size = s.value > 1 ? Math.min(4.5 + Math.log10(s.value) * 2.0, 8.0) : 4.4;

      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = PITCH_HEX[s.pitch];
      if (s.value > 1) {
        ctx.shadowColor = PITCH_HEX[s.pitch];
        ctx.shadowBlur = 6;
      }
      ctx.fillRect(-size * 0.5, -size * 0.5, size, size);
      ctx.restore();
    }
  }

  private drawMites(sim: Simulation): void {
    const ctx = this.ctx;
    for (const m of sim.snapshot.mites) {
      const isStunned = m.state === 'stunned';
      const bob = isStunned ? 0 : (Math.floor(m.walkPhase * 2) % 2) * 1.6;
      const isClimber = m.role === 'climber';
      const isScraper = m.role === 'scraper';

      ctx.save();
      ctx.translate(m.x, m.y + 4.5 + bob);
      if (isStunned) {
        ctx.rotate(Math.sin(m.stunRemaining * 42) * 0.45);
        ctx.globalAlpha = 0.65;
      }

      ctx.beginPath();
      ctx.moveTo(-2, 3.2);
      ctx.lineTo(-4.2, 7.2);
      ctx.moveTo(2, 3.2);
      ctx.lineTo(4.2, 7.2);
      ctx.strokeStyle = isScraper ? '#3FBF9A' : isClimber ? '#F2A93B' : '#BAC4D6';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 4.0, 0, Math.PI * 2);
      ctx.fillStyle = isScraper ? '#3FBF9A' : isClimber ? '#E3B46A' : '#BAC4D6';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      if (m.state === 'scraping' && m.scrapeProgress > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, 7.0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(m.scrapeProgress, 1));
        ctx.strokeStyle = '#9EF2D6';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      if (m.carriedPitch && m.carriedAmount > 0) {
        ctx.beginPath();
        ctx.arc(0, 6.8, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = PITCH_HEX[m.carriedPitch];
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawSecondaryBells(sim: Simulation): void {
    const ctx = this.ctx;
    for (const bell of sim.snapshot.secondaryBells) {
      const recoil = this.secondaryBellRecoils.get(bell.id) ?? 0;
      const color = PITCH_HEX[bell.pitch];
      const rgb = PITCH_RGB_STR[bell.pitch];
      const isSettling = bell.retuneDullRemaining > 0;

      ctx.save();
      ctx.translate(bell.position.x, bell.position.y + 18);
      const scale = 1 + 0.12 * recoil;
      ctx.scale(scale, scale);
      if (isSettling) ctx.globalAlpha = 0.65;

      // Soft pitch halo
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
      halo.addColorStop(0, `rgba(${rgb}, ${0.22 + 0.35 * recoil})`);
      halo.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();

      // Secondary bell silhouette
      ctx.shadowColor = color;
      ctx.shadowBlur = 8 + 10 * recoil;
      ctx.beginPath();
      ctx.moveTo(-14, -12);
      ctx.quadraticCurveTo(-12, 8, 0, 14);
      ctx.quadraticCurveTo(12, 8, 14, -12);
      ctx.closePath();
      ctx.fillStyle = `rgba(${rgb}, ${0.72 + 0.22 * recoil})`;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Clapper dot
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, -14, 3.0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.restore();
    }
  }

  private drawGreatBell(sim: Simulation): void {
    const ctx = this.ctx;
    const bellX = sim.content.constants.world.bellX;
    const bellY = 30;
    const dampening = Math.min(Math.max(sim.pileDampeningFactor, 0.25), 1.0);
    const strikerUnlocked = sim.stats.isUnlocked('feature.striker');
    const beatProgress = sim.strikerBeatProgress;
    const pitchColor = PITCH_HEX[sim.snapshot.greatBellPitch];
    const isSettling = sim.snapshot.retuneDullRemaining > 0;

    ctx.save();
    ctx.translate(bellX, bellY);

    if (strikerUnlocked) {
      const ringRadius = 56 - 20 * beatProgress;
      ctx.beginPath();
      ctx.arc(0, 2, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(242, 218, 168, ${0.22 + 0.68 * beatProgress})`;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    const haloAlpha = 0.12 + 0.24 * this.bellRecoil + 0.35 * this.bellTrueFlash;
    const grad = ctx.createRadialGradient(0, 2, 6, 0, 2, 46);
    grad.addColorStop(0, `rgba(${PITCH_RGB_STR[sim.snapshot.greatBellPitch]}, ${haloAlpha})`);
    grad.addColorStop(1, `rgba(${PITCH_RGB_STR[sim.snapshot.greatBellPitch]}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 2, 46, 0, Math.PI * 2);
    ctx.fill();

    const scale = 1 + 0.14 * this.bellRecoil;
    ctx.scale(scale, scale);
    ctx.globalAlpha = (0.55 + 0.45 * dampening) * (isSettling ? 0.68 : 1.0);

    ctx.beginPath();
    ctx.moveTo(-25, -18);
    ctx.quadraticCurveTo(-22, -1, -16, 12);
    ctx.quadraticCurveTo(-11, 25, 0, 25);
    ctx.quadraticCurveTo(11, 25, 16, 12);
    ctx.quadraticCurveTo(22, -1, 25, -18);
    ctx.closePath();

    ctx.fillStyle = '#D6B070';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = pitchColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -18, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = pitchColor;
    ctx.fill();

    ctx.restore();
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

  private drawBursts(): void {
    const ctx = this.ctx;
    for (const b of this.bursts) {
      const t = b.age / b.duration;
      const r = 10 + t * b.maxRadius;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${PITCH_RGB_STR[b.pitch]}, ${(1 - t) * 0.9})`;
      ctx.lineWidth = 2.4 * (1 - t * 0.5);
      ctx.stroke();
      ctx.restore();
    }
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
      ctx.shadowColor = g.color;
      ctx.shadowBlur = 8;
      ctx.fillStyle = g.color;
      ctx.fillText(g.text, 0, 0);
      ctx.restore();
    }
  }

  private traceCrystalSilhouette(pitch: Pitch, radius: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    if (pitch === 'amber') {
      // Triangle (Spec Section 8)
      for (let i = 0; i < 3; i++) {
        const angle = Math.PI / 2 + (i * 2 * Math.PI) / 3;
        const x = Math.cos(angle) * radius * 1.15;
        const y = Math.sin(angle) * radius * 1.15;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (pitch === 'cobalt') {
      // Diamond (Spec Section 8)
      ctx.moveTo(0, radius * 1.15);
      ctx.lineTo(radius * 0.85, 0);
      ctx.lineTo(0, -radius * 1.15);
      ctx.lineTo(-radius * 0.85, 0);
      ctx.closePath();
    } else {
      // Quartz hexagon (default)
      for (let i = 0; i < 6; i++) {
        const angle = Math.PI / 6 + (i * Math.PI) / 3;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }
}

export { isValidPylonPosition };
