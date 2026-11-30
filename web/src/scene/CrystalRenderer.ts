import { MAX_IMPLEMENTED_CHAMBER, sealSocketID } from '../core/crystalSystem';
import type { Simulation } from '../core/simulation';
import type { CrystalState, Pitch } from '../core/types';
import {
  PITCH_DARK_HEX,
  PITCH_HEX,
  PITCH_LIGHT_HEX,
  PITCH_RGB_STR,
  ProceduralTextures
} from './ProceduralTextures';

export interface CrystalFlashEntry {
  intensity: number;
  k: number;
}

export class CrystalRenderer {
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private readonly textures: ProceduralTextures;

  constructor(worldWidth: number, chamberHeight: number, textures: ProceduralTextures) {
    this.worldWidth = worldWidth;
    this.chamberHeight = chamberHeight;
    this.textures = textures;
  }

  /**
   * Traces the unique silhouette for each pitch (Spec §8):
   * - quartz: hexagon
   * - amber: triangle
   * - cobalt: diamond
   * - verdigris: round organic cluster (8-lobed rosette)
   * - violet: 5-pointed star
   */
  traceCrystalSilhouette(ctx: CanvasRenderingContext2D, pitch: Pitch, radius: number): void {
    ctx.beginPath();
    if (pitch === 'amber') {
      for (let i = 0; i < 3; i++) {
        const angle = Math.PI / 2 + (i * 2 * Math.PI) / 3;
        const x = Math.cos(angle) * radius * 1.18;
        const y = Math.sin(angle) * radius * 1.18;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (pitch === 'cobalt') {
      ctx.moveTo(0, radius * 1.2);
      ctx.lineTo(radius * 0.84, 0);
      ctx.lineTo(0, -radius * 1.2);
      ctx.lineTo(-radius * 0.84, 0);
      ctx.closePath();
    } else if (pitch === 'verdigris') {
      // Organic round mineral cluster (scalloped 8-lobe rosette)
      const lobes = 8;
      for (let i = 0; i < lobes * 2; i++) {
        const ang = (i * Math.PI) / lobes;
        const r = i % 2 === 0 ? radius * 1.06 : radius * 0.84;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (pitch === 'violet') {
      // 5-pointed faceted crystalline star
      const points = 5;
      for (let i = 0; i < points * 2; i++) {
        const ang = Math.PI / 2 + (i * Math.PI) / points;
        const r = i % 2 === 0 ? radius * 1.18 : radius * 0.54;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else {
      // Quartz / sky elongated hexagon
      for (let i = 0; i < 6; i++) {
        const angle = Math.PI / 6 + (i * Math.PI) / 3;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius * 1.08;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }

  drawCrystals(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    crystalFlashes: ReadonlyMap<number, CrystalFlashEntry>,
    elapsedSec: number,
    reduceMotion: boolean,
    sympatheticRatio = 0
  ): void {
    const regrowTime = sim.content.constants.crystals.socketRegrowTime;
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);

    for (const c of sim.snapshot.crystals) {
      if (c.kind === 'seal' || c.kind === 'lid') continue;
      if (c.chamberIndex > maxCh) continue;

      const arch = sim.content.crystals.archetypes.find((a) => a.kind === c.kind);
      const radius = arch?.radius ?? 18;
      const rgb = PITCH_RGB_STR[c.pitch];
      const isLeftWall = c.position.x < this.worldWidth * 0.5;

      ctx.save();
      ctx.translate(c.position.x, c.position.y);

      // 1. Carved stone mounting socket embedded in the wall
      ctx.fillStyle = '#151B26';
      ctx.beginPath();
      const baseDir = isLeftWall ? -1 : 1;
      ctx.moveTo(baseDir * (radius * 0.55), -radius * 0.85);
      ctx.lineTo(baseDir * (radius * 0.1), -radius * 0.5);
      ctx.lineTo(baseDir * (radius * 0.1), radius * 0.5);
      ctx.lineTo(baseDir * (radius * 0.55), radius * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle =
        sympatheticRatio > 0
          ? `rgba(${rgb}, ${0.22 + sympatheticRatio * 0.65})`
          : 'rgba(205, 220, 245, 0.14)';
      ctx.lineWidth = sympatheticRatio > 0 ? 1.1 + sympatheticRatio * 1.1 : 1;
      ctx.stroke();

      if (c.isAlive) {
        const damage = c.maxHP > 0 ? Math.min(Math.max(1 - c.hp / c.maxHP, 0), 1) : 0;
        const flashEntry = crystalFlashes.get(c.socketID);
        const flash = flashEntry?.intensity ?? 0;
        const kBoost = Math.min((flashEntry?.k ?? 1) - 1, 3);
        const scale = 1 - 0.08 * damage + (0.14 + 0.05 * kBoost) * flash;

        // Soft cached glow stamp behind the crystal
        const stamp = this.textures.glowStamps[c.pitch];
        const glowSize = radius * (3.2 + 1.4 * flash + 0.45 * kBoost);
        ctx.save();
        ctx.globalAlpha = 0.24 + 0.42 * flash + 0.08 * kBoost;
        ctx.drawImage(stamp, -glowSize * 0.5, -glowSize * 0.5, glowSize, glowSize);
        ctx.restore();

        ctx.scale(scale, scale);

        // Main faceted mineral body gradient
        this.traceCrystalSilhouette(ctx, c.pitch, radius);
        const bodyGrad = ctx.createLinearGradient(-radius * 0.8, radius * 0.9, radius * 0.8, -radius * 0.9);
        bodyGrad.addColorStop(0, PITCH_LIGHT_HEX[c.pitch]);
        bodyGrad.addColorStop(0.42, PITCH_HEX[c.pitch]);
        bodyGrad.addColorStop(1, PITCH_DARK_HEX[c.pitch]);
        ctx.fillStyle = bodyGrad;
        ctx.globalAlpha = 0.92 - 0.18 * damage + 0.08 * flash;
        ctx.fill();
        ctx.globalAlpha = 1;

        // Internal refractive facet planes (clipped to crystal silhouette)
        ctx.save();
        this.traceCrystalSilhouette(ctx, c.pitch, radius);
        ctx.clip();

        // Upper-left bright catchlight plane
        ctx.beginPath();
        ctx.moveTo(0, radius * 1.25);
        ctx.lineTo(-radius * 1.1, radius * 0.25);
        ctx.lineTo(-radius * 0.15, -radius * 0.15);
        ctx.lineTo(radius * 0.25, radius * 0.35);
        ctx.closePath();
        ctx.fillStyle = `rgba(255, 255, 255, ${0.26 + 0.32 * flash})`;
        ctx.fill();

        // Lower-right deep shadow plane
        ctx.beginPath();
        ctx.moveTo(0, -radius * 1.25);
        ctx.lineTo(radius * 1.1, -radius * 0.15);
        ctx.lineTo(radius * 0.15, radius * 0.15);
        ctx.lineTo(-radius * 0.35, -radius * 0.45);
        ctx.closePath();
        ctx.fillStyle = 'rgba(6, 10, 18, 0.36)';
        ctx.fill();

        // Inner crystalline spine line
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 + 0.4 * flash})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(-radius * 0.2, radius * 0.85);
        ctx.lineTo(0, 0);
        ctx.lineTo(radius * 0.25, -radius * 0.85);
        ctx.stroke();

        // Hit flash white-gold core bloom
        if (flash > 0.04) {
          ctx.fillStyle = `rgba(255, 252, 240, ${flash * 0.65})`;
          ctx.fillRect(-radius * 1.3, -radius * 1.3, radius * 2.6, radius * 2.6);
        }

        ctx.restore();

        // Crisp outer beveled edge
        this.traceCrystalSilhouette(ctx, c.pitch, radius);
        ctx.lineWidth = c.kind === 'mirror' ? 2.2 : 1.4 + 0.5 * kBoost * flash;
        ctx.strokeStyle = flash > 0.2 ? '#FFFFFF' : PITCH_LIGHT_HEX[c.pitch];
        ctx.stroke();

        // Archetype 1: Mirror — silvered beveled prism core + live glint sweep
        if (c.kind === 'mirror') {
          this.traceCrystalSilhouette(ctx, c.pitch, radius * 0.56);
          const mirrorGrad = ctx.createLinearGradient(-radius * 0.5, radius * 0.5, radius * 0.5, -radius * 0.5);
          mirrorGrad.addColorStop(0, '#FFFFFF');
          mirrorGrad.addColorStop(0.5, '#C8D8F8');
          mirrorGrad.addColorStop(1, '#6882B8');
          ctx.fillStyle = mirrorGrad;
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          if (!reduceMotion) {
            const sweep = ((elapsedSec * 0.8 + c.socketID * 0.37) % 2.4) - 1.2;
            if (Math.abs(sweep) < 0.7) {
              ctx.save();
              this.traceCrystalSilhouette(ctx, c.pitch, radius * 0.56);
              ctx.clip();
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
              ctx.lineWidth = 3.2;
              ctx.beginPath();
              ctx.moveTo(sweep * radius - 8, radius);
              ctx.lineTo(sweep * radius + 8, -radius);
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        // Archetype 2: Hollow — translucent geodesic shell + swirling charge core
        if (c.kind === 'hollow') {
          const cap = c.maxHP * (arch?.hollowCapacityMultiplier ?? 6.0);
          const ratio = cap > 0 ? Math.min(Math.max(c.charge / cap, 0), 1) : 0;

          ctx.beginPath();
          ctx.arc(0, 0, radius * 0.58, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(9, 14, 20, ${0.84 - 0.38 * ratio})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(158, 242, 214, 0.45)';
          ctx.lineWidth = 1.0;
          ctx.stroke();

          if (ratio > 0.01) {
            // Swirling inner charge orb
            const coreR = radius * (0.18 + 0.36 * ratio);
            const coreGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, coreR);
            coreGrad.addColorStop(0, '#FFFFFF');
            coreGrad.addColorStop(0.55, '#9EF2D6');
            coreGrad.addColorStop(1, 'rgba(63, 191, 154, 0.1)');
            ctx.fillStyle = coreGrad;
            ctx.beginPath();
            ctx.arc(0, 0, coreR, 0, Math.PI * 2);
            ctx.fill();

            // Outer circular charge gauge arc
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
            ctx.strokeStyle = '#9EF2D6';
            ctx.lineWidth = 2.6;
            ctx.stroke();
          }
        }

        // Archetype 3: Armored — heavy riveted dark-amethyst hexagonal shield rim
        if (c.kind === 'armored') {
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const ang = (i * Math.PI) / 3 + Math.PI / 6;
            const px = Math.cos(ang) * (radius + 4.5);
            const py = Math.sin(ang) * (radius + 4.5);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = 'rgba(30, 18, 48, 0.9)';
          ctx.lineWidth = 4.2;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(222, 198, 255, 0.88)';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Metallic corner rivets
          ctx.fillStyle = '#EBD9FF';
          for (let i = 0; i < 6; i++) {
            const ang = (i * Math.PI) / 3 + Math.PI / 6;
            ctx.beginPath();
            ctx.arc(
              Math.cos(ang) * (radius + 4.5),
              Math.sin(ang) * (radius + 4.5),
              1.6,
              0,
              Math.PI * 2
            );
            ctx.fill();
          }
        }

        // Damage fracture veins
        if (damage > 0.14) {
          ctx.beginPath();
          ctx.moveTo(0, radius * 0.52);
          ctx.lineTo(-radius * 0.22, 0.05 * radius);
          ctx.lineTo(radius * 0.26, -radius * 0.38);
          if (damage > 0.45) {
            ctx.moveTo(-radius * 0.22, 0.05 * radius);
            ctx.lineTo(-radius * 0.55, -radius * 0.22);
            ctx.moveTo(radius * 0.1, -radius * 0.15);
            ctx.lineTo(radius * 0.48, radius * 0.12);
          }
          ctx.strokeStyle = `rgba(10, 14, 22, ${0.52 + 0.45 * damage})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          // Subtle bright edge along fracture
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.22 * damage})`;
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      } else {
        // Regrowing crystalline bud
        const prog = regrowTime > 0 ? Math.min(Math.max(1 - c.regrowTimer / regrowTime, 0), 1) : 0;
        ctx.scale(0.32 + 0.68 * prog, 0.32 + 0.68 * prog);
        this.traceCrystalSilhouette(ctx, c.pitch, radius);
        ctx.fillStyle = `rgba(${rgb}, ${0.08 + 0.18 * prog})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb}, ${0.28 + 0.48 * prog})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  drawSeals(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    crystalFlashes: ReadonlyMap<number, CrystalFlashEntry>,
    sealStageFlash: number
  ): void {
    const maxCh = Math.min(sim.snapshot.unlockedChambers, MAX_IMPLEMENTED_CHAMBER);
    for (let ch = 1; ch <= maxCh; ch++) {
      if (ch === 6) {
        this.drawLid(ctx, sim, crystalFlashes);
        continue;
      }
      const seal = sim.snapshot.crystals.find((c) => c.socketID === sealSocketID(ch));
      if (seal) {
        this.drawSingleSeal(ctx, sim, seal, ch, crystalFlashes, sealStageFlash);
      }
    }
  }

  private drawSingleSeal(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    seal: CrystalState,
    chamberIndex: number,
    crystalFlashes: ReadonlyMap<number, CrystalFlashEntry>,
    sealStageFlash: number
  ): void {
    const stage = sim.snapshot.sealStages[chamberIndex] ?? 0;
    const x = seal.position.x;
    const y = seal.position.y;
    const nextPitch: Pitch =
      chamberIndex === 1
        ? 'amber'
        : chamberIndex === 2
          ? 'cobalt'
          : chamberIndex === 3
            ? 'verdigris'
            : 'violet';
    const nextColorRGB = PITCH_RGB_STR[nextPitch];
    const sealRGB = PITCH_RGB_STR[seal.pitch];

    ctx.save();
    ctx.translate(x, y);

    if (!seal.isAlive) {
      // Open luminous aperture bleeding the next chamber's light downward
      const grad = ctx.createRadialGradient(0, 28, 6, 0, 12, 92);
      grad.addColorStop(0, `rgba(${nextColorRGB}, 0.62)`);
      grad.addColorStop(0.45, `rgba(${nextColorRGB}, 0.2)`);
      grad.addColorStop(1, `rgba(${nextColorRGB}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 12, 92, 0, Math.PI * 2);
      ctx.fill();

      // Carved stone aperture pillars with resonant rim glow
      ctx.strokeStyle = `rgba(${nextColorRGB}, 0.85)`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-60, 18);
      ctx.lineTo(-60, 36);
      ctx.moveTo(60, 18);
      ctx.lineTo(60, 36);
      ctx.stroke();

      ctx.restore();
      return;
    }

    const flash = crystalFlashes.get(seal.socketID)?.intensity ?? 0;
    const damage = seal.maxHP > 0 ? Math.min(Math.max(1 - seal.hp / seal.maxHP, 0), 1) : 0;

    // Ambient halo behind the vaulted seal keystone
    const halo = ctx.createRadialGradient(0, -4, 12, 0, -4, 86);
    halo.addColorStop(0, `rgba(${sealRGB}, ${0.22 + 0.28 * flash + 0.34 * sealStageFlash})`);
    halo.addColorStop(0.6, `rgba(${nextColorRGB}, ${0.04 + 0.06 * stage})`);
    halo.addColorStop(1, `rgba(${sealRGB}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -4, 86, 0, Math.PI * 2);
    ctx.fill();

    const s = 1 + 0.04 * flash + 0.06 * sealStageFlash;
    ctx.scale(s, s);

    // Monumental vaulted keystone silhouette
    const traceKeystone = () => {
      ctx.beginPath();
      ctx.moveTo(-60, 34);
      ctx.lineTo(-54, -2);
      ctx.lineTo(-28, -36);
      ctx.lineTo(0, -48);
      ctx.lineTo(28, -36);
      ctx.lineTo(54, -2);
      ctx.lineTo(60, 34);
      ctx.closePath();
    };

    traceKeystone();
    const fillGrad = ctx.createLinearGradient(-45, 34, 45, -48);
    fillGrad.addColorStop(0, PITCH_LIGHT_HEX[seal.pitch]);
    fillGrad.addColorStop(0.45, `rgba(${sealRGB}, ${0.65 + 0.25 * flash})`);
    fillGrad.addColorStop(1, PITCH_DARK_HEX[seal.pitch]);
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Internal sculpted crystal facets
    ctx.save();
    traceKeystone();
    ctx.clip();

    // Central bright bevel plane
    ctx.beginPath();
    ctx.moveTo(-26, 34);
    ctx.lineTo(-14, -18);
    ctx.lineTo(0, -48);
    ctx.lineTo(14, -18);
    ctx.lineTo(26, 34);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 255, 255, ${0.16 + 0.26 * flash})`;
    ctx.fill();

    // Right shadow facet
    ctx.beginPath();
    ctx.moveTo(14, -18);
    ctx.lineTo(60, 34);
    ctx.lineTo(54, -2);
    ctx.lineTo(28, -36);
    ctx.lineTo(0, -48);
    ctx.closePath();
    ctx.fillStyle = 'rgba(6, 10, 18, 0.34)';
    ctx.fill();

    // Facet crease lines
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.32 + 0.3 * flash})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-28, -36);
    ctx.lineTo(-14, 16);
    ctx.lineTo(0, -48);
    ctx.lineTo(14, 16);
    ctx.lineTo(28, -36);
    ctx.stroke();

    ctx.restore();

    // Outer crystalline rim
    traceKeystone();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = flash > 0.2 ? '#FFFFFF' : PITCH_LIGHT_HEX[seal.pitch];
    ctx.stroke();

    // Progressive crack stages bleeding the next chamber's light
    if (stage >= 1 || damage > 0.08) {
      const traceCracks = () => {
        ctx.beginPath();
        ctx.moveTo(0, -46);
        ctx.lineTo(-9, -15);
        ctx.lineTo(6, 5);
        if (stage >= 2) {
          ctx.moveTo(-9, -15);
          ctx.lineTo(-36, -8);
          ctx.lineTo(-47, 12);
        }
        if (stage >= 3) {
          ctx.moveTo(6, 5);
          ctx.lineTo(34, -6);
          ctx.lineTo(46, 14);
        }
        if (stage >= 4) {
          ctx.moveTo(-9, -15);
          ctx.lineTo(11, 28);
          ctx.moveTo(16, -26);
          ctx.lineTo(28, 22);
        }
      };

      // Glow behind deep cracks
      if (stage >= 2) {
        traceCracks();
        ctx.strokeStyle = `rgba(${nextColorRGB}, ${0.45 + 0.14 * stage})`;
        ctx.lineWidth = 5.2;
        ctx.stroke();
      }
      // Crisp fissure core
      traceCracks();
      ctx.strokeStyle = stage >= 3 ? PITCH_LIGHT_HEX[nextPitch] : '#0C1018';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // 5 inlaid bronze-rimmed stage pips
    const pipSpacing = 13;
    const startX = -pipSpacing * 2;
    for (let i = 0; i < 5; i++) {
      const cracked = i < stage;
      const px = startX + i * pipSpacing;
      ctx.beginPath();
      ctx.arc(px, -58, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = cracked ? `rgb(${nextColorRGB})` : 'rgba(14, 18, 26, 0.85)';
      ctx.fill();
      ctx.strokeStyle = cracked ? '#FFFFFF' : `rgba(${sealRGB}, 0.55)`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawLid(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    crystalFlashes: ReadonlyMap<number, CrystalFlashEntry>
  ): void {
    const state = sim.snapshot;
    const bands = state.crystals.filter((c) => c.kind === 'lid');
    if (bands.length === 0) return;

    const topY = 6 * this.chamberHeight;
    const inCrescendo = state.crescendoRemaining > 0;

    if (state.lidBroken) {
      const glow = ctx.createRadialGradient(
        this.worldWidth * 0.5,
        topY,
        10,
        this.worldWidth * 0.5,
        topY,
        155
      );
      glow.addColorStop(0, 'rgba(255, 250, 228, 0.82)');
      glow.addColorStop(0.5, 'rgba(158, 228, 255, 0.28)');
      glow.addColorStop(1, 'rgba(158, 228, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.worldWidth * 0.5, topY, 155, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Monumental vaulted obsidian-and-bronze harmonic lintel
    ctx.save();
    ctx.fillStyle = this.textures.masonryPattern ?? '#181E2B';
    ctx.fillRect(8, topY - 70, this.worldWidth - 16, 70);

    const frameGrad = ctx.createLinearGradient(0, topY - 70, 0, topY);
    frameGrad.addColorStop(0, 'rgba(12, 16, 24, 0.86)');
    frameGrad.addColorStop(1, 'rgba(22, 30, 44, 0.62)');
    ctx.fillStyle = frameGrad;
    ctx.fillRect(8, topY - 70, this.worldWidth - 16, 70);

    // Bronze trim bar along bottom & top of the Lid
    ctx.strokeStyle = inCrescendo ? '#F2A93B' : 'rgba(214, 176, 112, 0.45)';
    ctx.lineWidth = inCrescendo ? 2.6 : 1.6;
    ctx.strokeRect(8.8, topY - 69.2, this.worldWidth - 17.6, 68.4);

    for (const band of bands) {
      const rgb = PITCH_RGB_STR[band.pitch];
      const hpRatio = band.maxHP > 0 ? Math.max(0, Math.min(1, band.hp / band.maxHP)) : 0;
      const bw = 58;
      const bh = 46;
      const bx = band.position.x - bw * 0.5;
      const by = band.position.y - bh * 0.5;
      const flash = crystalFlashes.get(band.socketID)?.intensity ?? 0;

      if (!band.isAlive) {
        // Shattered band streaming golden daylight
        const openGrad = ctx.createLinearGradient(bx, by + bh, bx, by);
        openGrad.addColorStop(0, `rgba(255, 250, 224, ${inCrescendo ? 0.85 : 0.45})`);
        openGrad.addColorStop(1, `rgba(158, 228, 255, ${inCrescendo ? 0.55 : 0.22})`);
        ctx.fillStyle = openGrad;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = PITCH_LIGHT_HEX[band.pitch];
        ctx.lineWidth = 1.6;
        ctx.strokeRect(bx, by, bw, bh);
      } else {
        // Faceted harmonic crystal lock
        const lockGrad = ctx.createLinearGradient(bx, by + bh, bx + bw, by);
        lockGrad.addColorStop(0, `rgba(${rgb}, ${0.42 + hpRatio * 0.35 + flash * 0.35})`);
        lockGrad.addColorStop(1, PITCH_DARK_HEX[band.pitch]);
        ctx.fillStyle = lockGrad;
        ctx.fillRect(bx, by, bw, bh);

        // Diagonal crystal facet glint
        ctx.fillStyle = `rgba(255, 255, 255, ${0.12 + flash * 0.32})`;
        ctx.beginPath();
        ctx.moveTo(bx, by + bh);
        ctx.lineTo(bx + bw * 0.65, by + bh);
        ctx.lineTo(bx + bw * 0.25, by);
        ctx.lineTo(bx, by);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = `rgba(${rgb}, ${0.72 + flash * 0.28})`;
        ctx.lineWidth = 2.0;
        ctx.strokeRect(bx, by, bw, bh);

        // Recessed HP bar
        ctx.fillStyle = 'rgba(8, 11, 18, 0.82)';
        ctx.fillRect(bx + 4, by + 4, bw - 8, 5);
        ctx.fillStyle = PITCH_HEX[band.pitch];
        ctx.fillRect(bx + 4, by + 4, (bw - 8) * hpRatio, 5);
      }

      // Upright label
      ctx.save();
      ctx.translate(band.position.x, band.position.y + 5);
      ctx.scale(1, -1);
      ctx.font = '700 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = band.isAlive ? '#F3F6FA' : '#182030';
      ctx.fillText(band.isAlive ? '×4' : 'OPEN', 0, 0);
      ctx.restore();
    }

    // Header caption
    ctx.save();
    ctx.translate(this.worldWidth * 0.5, topY - 82);
    ctx.scale(1, -1);
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = inCrescendo ? '#FFD994' : '#9AA6B8';
    ctx.fillText(
      inCrescendo ? 'CRESCENDO ACTIVE — BREAK ALL 5 BANDS' : 'THE LID — REQUIRES CRESCENDO & ×4',
      0,
      0
    );
    ctx.restore();

    ctx.restore();
  }
}
