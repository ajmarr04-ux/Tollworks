import { MAX_IMPLEMENTED_CHAMBER } from '../core/crystalSystem';
import { binTotalValue, getUnlockedLedges } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { Pitch } from '../core/types';
import { PITCH_ORDER } from '../core/types';
import type { CameraViewport } from './CameraController';
import {
  CHAMBER_THEMES,
  hash2,
  PITCH_HEX,
  PITCH_LIGHT_HEX,
  PITCH_RGB_STR,
  ProceduralTextures
} from './ProceduralTextures';
import type { VisualUpgradeState } from './UpgradeVisuals';

export class EnvironmentRenderer {
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private readonly textures: ProceduralTextures;

  constructor(worldWidth: number, chamberHeight: number, textures: ProceduralTextures) {
    this.worldWidth = worldWidth;
    this.chamberHeight = chamberHeight;
    this.textures = textures;
  }

  drawBackdrops(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    viewport: CameraViewport,
    elapsedSec: number,
    crescendoPulse: number,
    reduceMotion: boolean
  ): void {
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    const totalH = maxCh * this.chamberHeight;

    // 1. Base tiled basalt strata across the unlocked cavern with gentle depth parallax
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.worldWidth, totalH);
    ctx.clip();

    if (this.textures.basaltPattern) {
      const parallaxY = reduceMotion ? 0 : viewport.originY * 0.14;
      ctx.save();
      ctx.translate(0, parallaxY);
      ctx.fillStyle = this.textures.basaltPattern;
      ctx.fillRect(0, -parallaxY, this.worldWidth, totalH + 200);
      ctx.restore();
    } else {
      ctx.fillStyle = '#0D1119';
      ctx.fillRect(0, 0, this.worldWidth, totalH);
    }

    // 2. Per-chamber architectural ribs, mineral veins, and atmospheric tint
    const minVisibleCh = Math.max(1, Math.floor(viewport.originY / this.chamberHeight) + 1);
    const maxVisibleCh = Math.min(
      maxCh,
      Math.ceil((viewport.originY + viewport.height) / this.chamberHeight) + 1
    );

    for (let ch = minVisibleCh; ch <= maxVisibleCh; ch++) {
      const y0 = (ch - 1) * this.chamberHeight;
      const theme = CHAMBER_THEMES[ch] ?? CHAMBER_THEMES[1];

      // Atmospheric chamber wash
      ctx.fillStyle = theme.tint;
      ctx.fillRect(8, y0, this.worldWidth - 16, this.chamberHeight);

      // Recessed acoustic cathedral arches (2 tiers per chamber)
      this.drawChamberArchitecture(ctx, ch, y0, theme.archRGB, theme.veinRGB);

      // Subtle drifting bioluminescent dust motes
      this.drawAmbientMotes(ctx, ch, y0, theme.motePitch, elapsedSec, reduceMotion);
    }

    // 3. Cavern side-wall ambient occlusion vignette (gives strong cylindrical/vaulted depth)
    const aoLeft = ctx.createLinearGradient(8, 0, 74, 0);
    aoLeft.addColorStop(0, 'rgba(4, 6, 10, 0.72)');
    aoLeft.addColorStop(0.45, 'rgba(4, 6, 10, 0.24)');
    aoLeft.addColorStop(1, 'rgba(4, 6, 10, 0)');
    ctx.fillStyle = aoLeft;
    ctx.fillRect(8, 0, 66, totalH);

    const aoRight = ctx.createLinearGradient(this.worldWidth - 8, 0, this.worldWidth - 74, 0);
    aoRight.addColorStop(0, 'rgba(4, 6, 10, 0.72)');
    aoRight.addColorStop(0.45, 'rgba(4, 6, 10, 0.24)');
    aoRight.addColorStop(1, 'rgba(4, 6, 10, 0)');
    ctx.fillStyle = aoRight;
    ctx.fillRect(this.worldWidth - 74, 0, 66, totalH);

    // 4. Crescendo golden harmonic haze
    if (sim.snapshot.crescendoRemaining > 0) {
      const pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(crescendoPulse);
      const haze = ctx.createLinearGradient(0, 0, 0, totalH);
      haze.addColorStop(0, `rgba(242, 169, 59, ${0.04 + 0.04 * pulse})`);
      haze.addColorStop(0.5, `rgba(242, 169, 59, ${0.02 + 0.025 * pulse})`);
      haze.addColorStop(1, `rgba(255, 224, 158, ${0.07 + 0.05 * pulse})`);
      ctx.fillStyle = haze;
      ctx.fillRect(8, 0, this.worldWidth - 16, totalH);
    }

    ctx.restore();

    // 5. Daylight sky & volumetric sunlight shafts above the broken Lid
    if (sim.snapshot.lidBroken) {
      this.drawDaylightSky(ctx, elapsedSec, reduceMotion);
    }
  }

  private drawChamberArchitecture(
    ctx: CanvasRenderingContext2D,
    ch: number,
    y0: number,
    archRGB: string,
    veinRGB: string
  ): void {
    const cx = this.worldWidth * 0.5;
    const h = this.chamberHeight;

    ctx.save();

    // Subtle central acoustic resonance spine
    const spineGrad = ctx.createLinearGradient(cx - 85, 0, cx + 85, 0);
    spineGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    spineGrad.addColorStop(0.5, `rgba(${veinRGB}, 0.04)`);
    spineGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(cx - 85, y0, 170, h);

    // Recessed architectural ribs (2 vaulted bays per chamber)
    for (let bay = 0; bay < 2; bay++) {
      const bayY = y0 + bay * (h * 0.5);
      const bayH = h * 0.5;

      // Recessed dark arch niche
      ctx.beginPath();
      ctx.moveTo(46, bayY + 22);
      ctx.lineTo(46, bayY + bayH * 0.62);
      ctx.quadraticCurveTo(46, bayY + bayH - 18, cx, bayY + bayH - 12);
      ctx.quadraticCurveTo(this.worldWidth - 46, bayY + bayH - 18, this.worldWidth - 46, bayY + bayH * 0.62);
      ctx.lineTo(this.worldWidth - 46, bayY + 22);
      ctx.closePath();

      ctx.fillStyle = 'rgba(5, 7, 12, 0.24)';
      ctx.fill();

      // Carved stone rib outline
      ctx.strokeStyle = `rgba(${archRGB}, 0.58)`;
      ctx.lineWidth = 4.5;
      ctx.stroke();

      // Inner catchlight along the arch crown
      ctx.strokeStyle = `rgba(${veinRGB}, 0.09)`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Subtle vertical stone pilaster lines
      ctx.strokeStyle = 'rgba(5, 8, 14, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(46, bayY + 22);
      ctx.lineTo(46, bayY + bayH - 22);
      ctx.moveTo(this.worldWidth - 46, bayY + 22);
      ctx.lineTo(this.worldWidth - 46, bayY + bayH - 22);
      ctx.stroke();
    }

    // Chamber-specific delicate mineral veins in the basalt background
    ctx.strokeStyle = `rgba(${veinRGB}, 0.11)`;
    ctx.lineWidth = 1.1;
    for (let v = 0; v < 5; v++) {
      const side = v % 2 === 0 ? 1 : -1;
      const startX = side > 0 ? 10 : this.worldWidth - 10;
      const startY = y0 + 80 + v * 124 + (hash2(ch, v, 31) - 0.5) * 40;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      let px = startX;
      let py = startY;
      for (let seg = 1; seg <= 3; seg++) {
        px += side * (16 + hash2(ch * 10 + v, seg, 73) * 28);
        py += (hash2(ch * 10 + v, seg, 97) - 0.35) * 32;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawAmbientMotes(
    ctx: CanvasRenderingContext2D,
    ch: number,
    y0: number,
    pitch: Pitch,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const stamp = this.textures.glowStamps[pitch];
    const t = reduceMotion ? 0 : elapsedSec;
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const baseX = 28 + hash2(ch, i * 3 + 1, 211) * (this.worldWidth - 56);
      const baseY = y0 + 36 + hash2(ch, i * 3 + 2, 211) * (this.chamberHeight - 72);
      const phase = hash2(ch, i * 3 + 3, 211) * Math.PI * 2;
      const driftX = Math.sin(t * 0.45 + phase) * 9;
      const driftY = Math.cos(t * 0.32 + phase * 1.3) * 12;
      const twinkle = 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(t * 1.3 + phase * 2));
      const size = 6 + hash2(ch, i, 419) * 9;

      ctx.globalAlpha = twinkle;
      ctx.drawImage(stamp, baseX + driftX - size * 0.5, baseY + driftY - size * 0.5, size, size);
    }
    ctx.restore();
  }

  private drawDaylightSky(
    ctx: CanvasRenderingContext2D,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const topY = MAX_IMPLEMENTED_CHAMBER * this.chamberHeight;
    const skyGrad = ctx.createLinearGradient(0, topY - 40, 0, topY + 620);
    skyGrad.addColorStop(0, 'rgba(255, 232, 184, 0.96)');
    skyGrad.addColorStop(0.4, 'rgba(164, 226, 255, 0.98)');
    skyGrad.addColorStop(1, 'rgba(66, 138, 218, 1.0)');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-100, topY - 20, this.worldWidth + 200, 680);

    // Multi-layered volumetric god-rays pouring into Chamber 6
    const sway = reduceMotion ? 0 : Math.sin(elapsedSec * 0.5) * 10;
    const rays = [
      { topW: 72, botW: 155, alpha: 0.3, len: 520, off: 0 },
      { topW: 34, botW: 85, alpha: 0.22, len: 430, off: -22 + sway * 0.5 },
      { topW: 30, botW: 78, alpha: 0.2, len: 460, off: 26 - sway * 0.5 }
    ];
    for (const ray of rays) {
      const shaftGrad = ctx.createLinearGradient(0, topY, 0, topY - ray.len);
      shaftGrad.addColorStop(0, `rgba(255, 248, 222, ${ray.alpha})`);
      shaftGrad.addColorStop(0.6, `rgba(255, 240, 198, ${ray.alpha * 0.35})`);
      shaftGrad.addColorStop(1, 'rgba(255, 244, 210, 0)');
      ctx.fillStyle = shaftGrad;
      ctx.beginPath();
      ctx.moveTo(this.worldWidth * 0.5 - ray.topW + ray.off, topY);
      ctx.lineTo(this.worldWidth * 0.5 + ray.topW + ray.off, topY);
      ctx.lineTo(this.worldWidth * 0.5 + ray.botW + ray.off * 1.4, topY - ray.len);
      ctx.lineTo(this.worldWidth * 0.5 - ray.botW + ray.off * 1.4, topY - ray.len);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawWallsAndChutes(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    elapsedSec: number,
    chuteFlash: number,
    tremorFlash: number,
    reduceMotion: boolean
  ): void {
    const w = sim.content.constants.world;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    const totalH = maxCh * this.chamberHeight;
    const refl = sim.stats.value('wall.reflectivity');
    const prism = sim.snapshot.prismWalls;

    // 1. Chiseled stone side walls
    ctx.save();
    ctx.fillStyle = this.textures.masonryPattern ?? '#1E2530';
    ctx.fillRect(0, 0, 9, totalH);
    ctx.fillRect(this.worldWidth - 9, 0, 9, totalH);

    // Moss Lacquer (polish.moss_lacquer lvl 1..3): glossy protective amber-glass glaze on stone walls
    if (visuals.mossLacquerLevel > 0) {
      const glazeAlpha = 0.14 + visuals.mossLacquerRatio * 0.24;
      ctx.fillStyle = `rgba(242, 200, 118, ${glazeAlpha})`;
      ctx.fillRect(1, 0, 7.5, totalH);
      ctx.fillRect(this.worldWidth - 8.5, 0, 7.5, totalH);
    }

    // Inner stone bevel edge
    ctx.fillStyle = 'rgba(205, 220, 245, 0.14)';
    ctx.fillRect(8, 0, 1.2, totalH);
    ctx.fillRect(this.worldWidth - 9.2, 0, 1.2, totalH);

    // 2. Chamber ceiling dividers leaving the 120u central aperture
    const halfAp = w.apertureWidth * 0.5;
    const leftDivW = w.bellX - halfAp;
    const rightDivX = w.bellX + halfAp;
    const rightDivW = this.worldWidth - rightDivX;

    for (let ch = 1; ch <= maxCh; ch++) {
      const ceilY = ch * this.chamberHeight - 16;

      // Stone slab fill
      ctx.fillStyle = this.textures.masonryPattern ?? '#1E2530';
      ctx.fillRect(0, ceilY, leftDivW, 16);
      ctx.fillRect(rightDivX, ceilY, rightDivW, 16);

      // Carved stone corbel brackets flanking the aperture
      ctx.fillStyle = '#141B26';
      ctx.beginPath();
      ctx.moveTo(leftDivW - 18, ceilY);
      ctx.lineTo(leftDivW, ceilY);
      ctx.lineTo(leftDivW, ceilY - 12);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(rightDivX + 18, ceilY);
      ctx.lineTo(rightDivX, ceilY);
      ctx.lineTo(rightDivX, ceilY - 12);
      ctx.closePath();
      ctx.fill();

      // Top highlight & bottom shadow bevel on ceiling slabs
      ctx.fillStyle = 'rgba(215, 228, 250, 0.18)';
      ctx.fillRect(0, ceilY + 14.4, leftDivW, 1.6);
      ctx.fillRect(rightDivX, ceilY + 14.4, rightDivW, 1.6);
      ctx.fillStyle = 'rgba(4, 6, 10, 0.65)';
      ctx.fillRect(0, ceilY, leftDivW, 2.0);
      ctx.fillRect(rightDivX, ceilY, rightDivW, 2.0);

      // Aperture stone rim caps
      ctx.fillStyle = 'rgba(237, 239, 245, 0.28)';
      ctx.fillRect(leftDivW - 2, ceilY, 2, 16);
      ctx.fillRect(rightDivX, ceilY, 2, 16);
    }

    // 3. Inner stone reflective rims — polished mirror sheen, Second Echo rail & Prism Wall sconces
    const rimAlpha = 0.08 + refl * 0.72;
    const rimWidth = 1.4 + refl * 2.4;
    const shimmer = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsedSec * 2.2);

    const drawRim = (x: number, isLeft: boolean, isPrism: boolean) => {
      ctx.save();
      if (isPrism) {
        const grad = ctx.createLinearGradient(0, 0, 0, totalH);
        grad.addColorStop(0, `rgba(237, 239, 245, ${Math.max(rimAlpha, 0.6)})`);
        grad.addColorStop(0.28, `rgba(242, 169, 59, ${Math.max(rimAlpha, 0.76)})`);
        grad.addColorStop(0.55, `rgba(62, 107, 242, ${Math.max(rimAlpha, 0.8)})`);
        grad.addColorStop(0.8, `rgba(63, 191, 154, ${Math.max(rimAlpha, 0.76)})`);
        grad.addColorStop(1, `rgba(164, 107, 242, ${Math.max(rimAlpha, 0.8)})`);
        ctx.fillStyle = grad;
        ctx.shadowColor = '#6F9BFF';
        ctx.shadowBlur = 9 + shimmer * 5;
        ctx.fillRect(x, 0, rimWidth + 0.8, totalH - 16);

        // Faceted prism sconces along active Prism Wall
        ctx.shadowBlur = 0;
        const sconceX = isLeft ? x + rimWidth + 0.8 : x;
        const dir = isLeft ? 1 : -1;
        for (let py = 190; py < totalH - 60; py += 220) {
          ctx.beginPath();
          ctx.moveTo(sconceX, py + 7);
          ctx.lineTo(sconceX + dir * 4.5, py);
          ctx.lineTo(sconceX, py - 7);
          ctx.closePath();
          ctx.fillStyle = 'rgba(220, 238, 255, 0.85)';
          ctx.fill();
        }
      } else {
        if (refl > 0.01) {
          ctx.shadowColor = '#EDEFF5';
          ctx.shadowBlur = 4 + refl * 10;
        }
        ctx.fillStyle = `rgba(237, 239, 245, ${rimAlpha})`;
        ctx.fillRect(x, 0, rimWidth, totalH - 16);
      }

      // Second Echo (polish.second_echo): crisp parallel inner reflection rail
      if (visuals.secondEcho) {
        ctx.shadowBlur = 0;
        const echoX = isLeft ? x + rimWidth + 2.2 : x - 3.2;
        ctx.fillStyle = `rgba(215, 232, 255, ${0.28 + refl * 0.35})`;
        ctx.fillRect(echoX, 0, 1.0, totalH - 16);
      }
      ctx.restore();
    };

    drawRim(8, true, prism.left);
    drawRim(this.worldWidth - 8 - rimWidth, false, prism.right);

    // 4. Floor chutes with recessed grates & bank-flash glow
    const rightW = this.worldWidth - w.rightChuteX;
    this.drawChute(ctx, 0, w.leftChuteX, chuteFlash);
    this.drawChute(ctx, w.rightChuteX, rightW, chuteFlash);

    // Subtle cavern floor plinth line between chutes
    ctx.fillStyle = 'rgba(205, 220, 245, 0.14)';
    ctx.fillRect(w.leftChuteX, 0, w.rightChuteX - w.leftChuteX, 1.5);

    // 5. Floor Tremor (bell.floor_tremor lvl 1..11): carved bronze seismic vents + strike ripple
    if (visuals.floorTremorLevel > 0) {
      const r = visuals.floorTremorRatio;
      const ventW = 14 + r * 22;
      const ventAlpha = 0.35 + r * 0.55;
      ctx.fillStyle = `rgba(214, 176, 112, ${ventAlpha})`;
      ctx.fillRect(w.bellX - 38 - ventW, 0, ventW, 2.4 + r * 1.4);
      ctx.fillRect(w.bellX + 38, 0, ventW, 2.4 + r * 1.4);

      if (tremorFlash > 0.02) {
        const spread = (1 - tremorFlash) * (65 + r * 110);
        const rippleGrad = ctx.createLinearGradient(
          w.bellX - 35 - spread,
          0,
          w.bellX + 35 + spread,
          0
        );
        rippleGrad.addColorStop(0, 'rgba(242, 169, 59, 0)');
        rippleGrad.addColorStop(0.25, `rgba(242, 169, 59, ${tremorFlash * (0.45 + r * 0.4)})`);
        rippleGrad.addColorStop(0.5, `rgba(255, 240, 200, ${tremorFlash * (0.3 + r * 0.35)})`);
        rippleGrad.addColorStop(0.75, `rgba(242, 169, 59, ${tremorFlash * (0.45 + r * 0.4)})`);
        rippleGrad.addColorStop(1, 'rgba(242, 169, 59, 0)');
        ctx.fillStyle = rippleGrad;
        ctx.fillRect(w.bellX - 35 - spread, 0, (35 + spread) * 2, 4.5 + r * 3.5);
      }
    }

    ctx.restore();
  }

  private drawChute(
    ctx: CanvasRenderingContext2D,
    x: number,
    width: number,
    chuteFlash: number
  ): void {
    // Deep recessed pit
    ctx.fillStyle = '#05070B';
    ctx.fillRect(x, 0, width, 12);

    // Iron grate bars
    ctx.strokeStyle = 'rgba(130, 148, 176, 0.38)';
    ctx.lineWidth = 1.1;
    for (let gx = x + 4; gx < x + width - 2; gx += 5) {
      ctx.beginPath();
      ctx.moveTo(gx, 1);
      ctx.lineTo(gx, 11);
      ctx.stroke();
    }

    // Beveled brass-slate rim
    ctx.strokeStyle = 'rgba(214, 176, 112, 0.52)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(x + 0.7, 0.7, width - 1.4, 11.2);

    if (chuteFlash > 0.01) {
      const well = ctx.createLinearGradient(0, 0, 0, 26);
      well.addColorStop(0, `rgba(255, 236, 188, ${0.62 * chuteFlash})`);
      well.addColorStop(1, 'rgba(237, 239, 245, 0)');
      ctx.fillStyle = well;
      ctx.fillRect(x, 0, width, 26);
    }
  }

  drawLedges(ctx: CanvasRenderingContext2D, sim: Simulation): void {
    const ledges = getUnlockedLedges(sim.snapshot, sim.content);
    for (const ledge of ledges) {
      const isLeft = ledge.xMin < this.worldWidth * 0.5;

      // Carved corbel bracket supporting the shelf from the wall
      ctx.save();
      ctx.fillStyle = '#151C28';
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(ledge.xMin, ledge.y - 8);
        ctx.lineTo(ledge.xMin + ledge.width * 0.55, ledge.y - 8);
        ctx.lineTo(ledge.xMin, ledge.y - 24);
      } else {
        ctx.moveTo(ledge.xMax, ledge.y - 8);
        ctx.lineTo(ledge.xMax - ledge.width * 0.55, ledge.y - 8);
        ctx.lineTo(ledge.xMax, ledge.y - 24);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(205, 220, 245, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Textured stone shelf
      ctx.fillStyle = this.textures.masonryPattern ?? '#252E3C';
      ctx.fillRect(ledge.xMin, ledge.y - 9, ledge.width, 9);

      // Top highlight & bottom shadow bevel
      ctx.fillStyle = 'rgba(237, 239, 245, 0.28)';
      ctx.fillRect(ledge.xMin, ledge.y - 1.6, ledge.width, 1.6);
      ctx.fillStyle = 'rgba(5, 7, 11, 0.65)';
      ctx.fillRect(ledge.xMin, ledge.y - 9, ledge.width, 1.6);

      // Stranded multi-pitch shard mound on ledge
      const bin = sim.snapshot.ledgePiles[ledge.id];
      if (bin) {
        const total = binTotalValue(bin);
        if (total > 0.05) {
          let dominantPitch: Pitch = 'amber';
          let bestVal = 0;
          for (const p of PITCH_ORDER) {
            const v = bin.values[p] ?? 0;
            if (v > bestVal) {
              bestVal = v;
              dominantPitch = p;
            }
          }

          const moundH = Math.min(5 + Math.log10(total + 1) * 9.5, 24);
          const cx = (ledge.xMin + ledge.xMax) * 0.5;

          const grad = ctx.createLinearGradient(0, ledge.y, 0, ledge.y + moundH);
          grad.addColorStop(0, `rgba(${PITCH_RGB_STR[dominantPitch]}, 0.55)`);
          grad.addColorStop(0.65, `rgba(${PITCH_RGB_STR[dominantPitch]}, 0.88)`);
          grad.addColorStop(1, PITCH_LIGHT_HEX[dominantPitch]);

          ctx.beginPath();
          ctx.moveTo(ledge.xMin + 6, ledge.y);
          ctx.lineTo(cx - ledge.width * 0.22, ledge.y + moundH * 0.62);
          ctx.lineTo(cx - ledge.width * 0.08, ledge.y + moundH * 0.48);
          ctx.lineTo(cx, ledge.y + moundH);
          ctx.lineTo(cx + ledge.width * 0.14, ledge.y + moundH * 0.58);
          ctx.lineTo(cx + ledge.width * 0.28, ledge.y + moundH * 0.42);
          ctx.lineTo(ledge.xMax - 6, ledge.y);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.strokeStyle = PITCH_HEX[dominantPitch];
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }
}
