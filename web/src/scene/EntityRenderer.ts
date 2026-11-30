import { parseMossKey } from '../core/mossSystem';
import { apertureBoundaryForPosition } from '../core/pylonSystem';
import { heightmapBinHeight } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { Pitch, Vec2 } from '../core/types';
import { PITCH_ORDER } from '../core/types';
import {
  hash2,
  PITCH_DARK_HEX,
  PITCH_HEX,
  PITCH_LIGHT_HEX,
  PITCH_RGB_STR,
  ProceduralTextures
} from './ProceduralTextures';
import type { VisualUpgradeState } from './UpgradeVisuals';

export interface PylonDragPreview {
  pylonID: number;
  position: Vec2;
  valid: boolean;
}

export class EntityRenderer {
  private readonly worldWidth: number;
  private readonly textures: ProceduralTextures;

  constructor(worldWidth: number, textures: ProceduralTextures) {
    this.worldWidth = worldWidth;
    this.textures = textures;
  }

  drawMossSegments(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const segments = sim.snapshot.mossSegments;
    if (segments.length === 0) return;
    const segH = sim.content.constants.moss.segmentHeight;

    ctx.save();
    for (const key of segments) {
      const parsed = parseMossKey(key);
      if (!parsed) continue;
      const y0 = parsed.index * segH;
      const isLeft = parsed.side === 'left';
      const baseX = isLeft ? 0 : this.worldWidth - 14;
      const dir = isLeft ? 1 : -1;

      // Textured moss body anchored to wall
      ctx.fillStyle = this.textures.mossPattern ?? 'rgba(30, 74, 56, 0.9)';
      ctx.fillRect(baseX, y0, 14, segH);

      // Organic scalloped velvet cushion edge
      const edgeX = isLeft ? 13 : this.worldWidth - 13;
      ctx.beginPath();
      ctx.moveTo(edgeX - dir * 5, y0);
      const bumps = 5;
      for (let k = 0; k < bumps; k++) {
        const by = y0 + (k + 0.5) * (segH / bumps);
        const bulge = 3.5 + hash2(parsed.index, k, 521) * 4.5;
        ctx.quadraticCurveTo(
          edgeX + dir * bulge,
          by,
          edgeX - dir * 1,
          y0 + (k + 1) * (segH / bumps)
        );
      }
      ctx.lineTo(edgeX - dir * 5, y0 + segH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(42, 118, 88, 0.78)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(116, 224, 178, 0.35)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Subtle bioluminescent spores drifting off the moss
      const t = reduceMotion ? 0 : elapsedSec;
      for (let s = 0; s < 2; s++) {
        const phase = hash2(parsed.index, s, 991) * Math.PI * 2;
        const sx = edgeX + dir * (4 + (Math.sin(t * 1.1 + phase) * 0.5 + 0.5) * 6);
        const sy = y0 + (0.25 + s * 0.5) * segH + Math.cos(t * 0.9 + phase) * 4;
        ctx.fillStyle = 'rgba(158, 242, 214, 0.55)';
        ctx.beginPath();
        ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawFloorHeightmap(ctx: CanvasRenderingContext2D, sim: Simulation): void {
    const hm = sim.snapshot.floorHeightmap;
    const sc = sim.content.constants.shards;
    if (hm.bins.length === 0) return;

    let maxH = 0;
    const pitchTotals: Record<Pitch, number> = {
      quartz: 0,
      amber: 0,
      cobalt: 0,
      verdigris: 0,
      violet: 0,
      sky: 0
    };

    for (let i = 0; i < hm.bins.length; i++) {
      const h = Math.min(heightmapBinHeight(hm, i, sc.heightPerShardValue), sc.maxBinHeight);
      if (h > maxH) maxH = h;
      const bin = hm.bins[i];
      for (const p of PITCH_ORDER) {
        pitchTotals[p] += bin.values[p] ?? 0;
      }
    }

    if (maxH <= 0.05) return;

    let dominantPitch: Pitch = 'quartz';
    let bestPitchVal = 0;
    for (const p of PITCH_ORDER) {
      if (pitchTotals[p] > bestPitchVal) {
        bestPitchVal = pitchTotals[p];
        dominantPitch = p;
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 0; i < hm.bins.length; i++) {
      const h = Math.min(heightmapBinHeight(hm, i, sc.heightPerShardValue), sc.maxBinHeight);
      ctx.lineTo((i + 0.5) * hm.binWidth, h);
    }
    ctx.lineTo(this.worldWidth, 0);
    ctx.closePath();

    const pileGrad = ctx.createLinearGradient(0, 0, 0, Math.max(maxH, 8));
    pileGrad.addColorStop(0, PITCH_DARK_HEX[dominantPitch]);
    pileGrad.addColorStop(0.55, `rgba(${PITCH_RGB_STR[dominantPitch]}, 0.85)`);
    pileGrad.addColorStop(1, PITCH_LIGHT_HEX[dominantPitch]);
    ctx.fillStyle = pileGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    for (let i = 0; i < hm.bins.length; i += 2) {
      const h = Math.min(heightmapBinHeight(hm, i, sc.heightPerShardValue), sc.maxBinHeight);
      if (h < 2.2) continue;
      const bin = hm.bins[i];
      let binPitch: Pitch = dominantPitch;
      let bMax = 0;
      for (const p of PITCH_ORDER) {
        const v = bin.values[p] ?? 0;
        if (v > bMax) {
          bMax = v;
          binPitch = p;
        }
      }
      const bx = (i + 0.5) * hm.binWidth;
      ctx.fillStyle = `rgba(${PITCH_RGB_STR[binPitch]}, 0.65)`;
      ctx.beginPath();
      ctx.moveTo(bx - 4, 0);
      ctx.lineTo(bx, h * 0.92);
      ctx.lineTo(bx + 4, 0);
      ctx.closePath();
      ctx.fill();

      if (h > 4 && hash2(i, 3, 773) > 0.45) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillRect(bx - 0.8, h * 0.72, 1.6, 1.6);
      }
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  drawStructureFixtures(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const unlocked = sim.snapshot.unlockedDiscoveries;
    const t = reduceMotion ? 0 : elapsedSec;

    // Chamber 1: Mite Burrow (88, 0) — Arched stone tunnel enriched by mite.hatch (lvl 1..60)
    if (unlocked.includes('discovery.mite_burrow')) {
      const hatchR = visuals.miteHatchRatio;
      const archR = 14.5 + hatchR * 4.5;
      ctx.save();
      ctx.translate(88, 0);

      // Warm interior glow intensifies with colony size
      const glow = ctx.createRadialGradient(0, 4, 2, 0, 4, 18 + hatchR * 10);
      glow.addColorStop(0, `rgba(242, 169, 59, ${0.38 + hatchR * 0.35})`);
      glow.addColorStop(1, 'rgba(242, 169, 59, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 4, 18 + hatchR * 10, 0, Math.PI, false);
      ctx.fill();

      // Carved stone archway rim
      ctx.beginPath();
      ctx.arc(0, 0, archR, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = '#222B3A';
      ctx.fill();
      ctx.strokeStyle = `rgba(214, 176, 112, ${0.42 + hatchR * 0.4})`;
      ctx.lineWidth = 1.3 + hatchR * 0.6;
      ctx.stroke();

      // Carved voussoir arch stones appear as colony expands
      if (visuals.miteHatchLevel >= 3) {
        const stones = Math.min(3 + Math.floor(visuals.miteHatchLevel / 10), 7);
        ctx.strokeStyle = 'rgba(10, 14, 22, 0.6)';
        ctx.lineWidth = 0.9;
        for (let i = 1; i < stones; i++) {
          const ang = (i * Math.PI) / stones;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * (archR - 4.2), Math.sin(ang) * (archR - 4.2));
          ctx.lineTo(Math.cos(ang) * archR, Math.sin(ang) * archR);
          ctx.stroke();
        }
      }

      // Dark tunnel recess
      ctx.beginPath();
      ctx.arc(0, 0, archR - 4.0, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = '#070A10';
      ctx.fill();

      // Burrow lantern(s)
      ctx.fillStyle = '#F2C16B';
      ctx.beginPath();
      ctx.arc(0, archR - 7.5, 1.7 + hatchR * 0.7, 0, Math.PI * 2);
      ctx.fill();
      if (visuals.miteHatchLevel >= 12) {
        ctx.beginPath();
        ctx.arc(-archR * 0.52, 4.5, 1.3, 0, Math.PI * 2);
        ctx.arc(archR * 0.52, 4.5, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Chamber 1: Striker Arm (278, 30) — build, tempo flywheel, tireless core, off_beat counter-arm
    if (unlocked.includes('discovery.striker_arm')) {
      const built = sim.stats.isUnlocked('feature.striker') || visuals.strikerBuilt;
      const swing = built ? Math.sin(sim.strikerBeatProgress * Math.PI * 2) * 0.28 : 0;
      const tempoR = visuals.strikerTempoRatio;

      ctx.save();
      ctx.translate(278, 30);

      // Stone pedestal mount
      ctx.fillStyle = '#1B2330';
      ctx.fillRect(-8, -22, 16, 10);
      ctx.strokeStyle = built ? 'rgba(214, 176, 112, 0.52)' : 'rgba(214, 176, 112, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-8, -22, 16, 10);

      // Tempo escapement brass flywheel behind pivot hub (striker.tempo lvl 1..15)
      if (built && visuals.strikerTempoLevel > 0) {
        const wheelR = 6.5 + tempoR * 5.5;
        const spin = t * (2.2 + tempoR * 5.8);
        const teeth = 6 + Math.floor(tempoR * 6);
        ctx.save();
        ctx.translate(0, -14);
        ctx.rotate(spin);
        ctx.beginPath();
        ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(214, 176, 112, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        // Spokes & teeth
        ctx.strokeStyle = 'rgba(242, 218, 168, 0.65)';
        ctx.lineWidth = 1.0;
        for (let i = 0; i < teeth; i++) {
          const ang = (i * Math.PI * 2) / teeth;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * (wheelR - 2.5), Math.sin(ang) * (wheelR - 2.5));
          ctx.lineTo(Math.cos(ang) * (wheelR + 2.0), Math.sin(ang) * (wheelR + 2.0));
          ctx.stroke();
        }
        ctx.restore();
      }

      // Pivoting brass arm
      ctx.save();
      ctx.rotate(swing);
      ctx.strokeStyle = built ? '#D6B070' : 'rgba(214, 176, 112, 0.34)';
      ctx.lineWidth = built ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(-22, 7);
      ctx.stroke();

      // Hammer head at tip
      ctx.save();
      ctx.translate(-22, 7);
      ctx.rotate(-0.6);
      ctx.fillStyle = built ? '#F2DAA8' : 'rgba(242, 218, 168, 0.35)';
      ctx.fillRect(-5.5, -3.2, 11, 6.4);
      ctx.strokeStyle = '#6E4C20';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-5.5, -3.2, 11, 6.4);
      ctx.restore();

      // Off-beat secondary counter-arm (striker.off_beat)
      if (built && visuals.strikerOffBeat) {
        ctx.strokeStyle = '#90B4FF';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(13, -3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(13, -3, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = '#D4E4FF';
        ctx.fill();
      }
      ctx.restore();

      // Gear pivot hub (+ incandescent amber core for striker.tireless)
      ctx.beginPath();
      ctx.arc(0, -14, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = built ? '#D6B070' : 'rgba(214, 176, 112, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#F8E7C0';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      if (built && visuals.strikerTireless) {
        ctx.beginPath();
        ctx.arc(0, -14, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFF3C4';
        ctx.fill();
      }
      ctx.restore();
    }

    // Chamber 1: Polishing Rig (10, 325) — scales from single pad to twin-wheel brass gantry (polish.walls lvl 1..9)
    if (unlocked.includes('discovery.polishing_rig')) {
      const polished = sim.stats.isUnlocked('feature.echo_order1') || visuals.polishWallsLevel > 0;
      const pRatio = visuals.polishWallsRatio;
      ctx.save();
      ctx.translate(10, 325);

      const railH = 28 + pRatio * 18;
      ctx.fillStyle = polished ? '#C8A05E' : 'rgba(200, 160, 94, 0.36)';
      ctx.fillRect(-2, -railH * 0.5, 6, railH);

      const drawWheel = (wy: number, radius: number, dir: number) => {
        ctx.save();
        ctx.translate(6, wy);
        ctx.rotate(polished ? t * (3.2 + pRatio * 3.5) * dir : 0);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = polished ? 'rgba(237, 239, 245, 0.88)' : 'rgba(237, 239, 245, 0.28)';
        ctx.fill();
        ctx.strokeStyle = '#D6B070';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-radius * 0.65, 0);
        ctx.lineTo(radius * 0.65, 0);
        ctx.moveTo(0, -radius * 0.65);
        ctx.lineTo(0, radius * 0.65);
        ctx.strokeStyle = 'rgba(20, 26, 36, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      };

      if (visuals.polishWallsLevel >= 4) {
        drawWheel(9, 5.2 + pRatio * 1.8, 1);
        drawWheel(-9, 5.2 + pRatio * 1.8, -1);
      } else {
        drawWheel(0, 5.4 + pRatio * 2.0, 1);
      }
      ctx.restore();
    }

    // Chamber 2: Tuning Hall (58, 760) & Listening Post (332, 760)
    if (unlocked.includes('discovery.seal1_broken')) {
      // Tuning Hall — broad_mouth widens tines; phase_lock adds 1..3 rotating brass astrolabe rings
      const pitchHex = PITCH_HEX[sim.snapshot.greatBellPitch];
      const tineSpread = 7.5 + visuals.broadMouthRatio * 4.5;
      ctx.save();
      ctx.translate(58, 760);

      // Plinth
      ctx.fillStyle = '#1B2230';
      ctx.fillRect(-14, -18, 28, 7);
      ctx.strokeStyle = 'rgba(214, 176, 112, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-14, -18, 28, 7);

      const stamp = this.textures.glowStamps[sim.snapshot.greatBellPitch];
      ctx.save();
      ctx.globalAlpha = 0.26 + visuals.phaseLockRatio * 0.25;
      ctx.drawImage(stamp, -22, -14, 44, 44);
      ctx.restore();

      // Phase Lock rotating brass astrolabe rings (tuning.phase_lock lvl 1..7)
      if (visuals.phaseLockLevel > 0) {
        const ringCount = visuals.phaseLockLevel >= 6 ? 3 : visuals.phaseLockLevel >= 3 ? 2 : 1;
        for (let ri = 0; ri < ringCount; ri++) {
          ctx.save();
          ctx.translate(0, 4);
          ctx.rotate(t * (0.9 + ri * 0.45) * (ri % 2 === 0 ? 1 : -1));
          ctx.beginPath();
          ctx.ellipse(0, 0, 15 + ri * 3.2, 7 + ri * 2.2, 0.4 * ri, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(214, 176, 112, ${0.42 + visuals.phaseLockRatio * 0.45})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Tuning fork
      ctx.strokeStyle = pitchHex;
      ctx.lineWidth = 2.4 + visuals.broadMouthRatio * 0.6;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(0, 0);
      ctx.moveTo(-tineSpread, 15);
      ctx.lineTo(-tineSpread, 2);
      ctx.quadraticCurveTo(-tineSpread, -2.5, 0, -2.5);
      ctx.quadraticCurveTo(tineSpread, -2.5, tineSpread, 2);
      ctx.lineTo(tineSpread, 15);
      ctx.stroke();
      ctx.restore();

      // Listening Post — deeper_hum & sustain expand concentric brass collector rings
      ctx.save();
      ctx.translate(332, 760);
      const hum = sim.snapshot.humLevel;
      const dishBonus = visuals.deeperHumRatio * 4.5 + visuals.sustainRatio * 2.5;
      const outerR = 13.5 + dishBonus;

      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 169, 59, ${0.1 + 0.35 * hum + visuals.deeperHumRatio * 0.1})`;
      ctx.fill();
      ctx.strokeStyle = hum >= 0.99 ? '#FFD994' : 'rgba(214, 176, 112, 0.68)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Extra concentric acoustic rings from Deeper Hum / Sustain
      const extraRings = Math.min(Math.ceil((visuals.deeperHumLevel + visuals.sustainLevel) / 3), 3);
      for (let ri = 1; ri <= extraRings; ri++) {
        ctx.beginPath();
        ctx.arc(0, 0, outerR - ri * 3.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 218, 168, 0.35)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(0, 0, 9.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, hum));
      ctx.strokeStyle = '#F2A93B';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 4.0 + visuals.deeperHumRatio * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD994';
      ctx.fill();
      ctx.restore();
    }

    // Chamber 3: Pylon Workshop (58, 1460)
    if (unlocked.includes('discovery.seal2_broken')) {
      ctx.save();
      ctx.translate(58, 1460);
      ctx.fillStyle = '#182236';
      ctx.fillRect(-14, -17, 28, 6);
      ctx.strokeStyle = 'rgba(144, 180, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-14, -17, 28, 6);

      const bob = Math.sin(t * 2.2) * 2.2;
      ctx.translate(0, bob);
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, -12);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      const latheGrad = ctx.createLinearGradient(-8, 10, 8, -10);
      latheGrad.addColorStop(0, '#90B4FF');
      latheGrad.addColorStop(1, '#1A3480');
      ctx.fillStyle = latheGrad;
      ctx.fill();
      ctx.strokeStyle = '#D4E4FF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 4: Scraper Den (58, 2160) — sharp_tools lengthens crossed blades; moss_ward adds glowing ward lanterns
    if (unlocked.includes('discovery.first_moss')) {
      const bladeLen = 7 + visuals.sharpToolsRatio * 4.5;
      ctx.save();
      ctx.translate(58, 2160);

      // Moss Ward flanking glowing sigil posts (scraper.moss_ward lvl 1..5)
      if (visuals.mossWardLevel > 0) {
        const wAlpha = 0.4 + visuals.mossWardRatio * 0.55;
        ctx.fillStyle = `rgba(158, 242, 214, ${wAlpha})`;
        ctx.beginPath();
        ctx.arc(-18, 2, 2.2 + visuals.mossWardRatio * 1.4, 0, Math.PI * 2);
        ctx.arc(18, 2, 2.2 + visuals.mossWardRatio * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(24, 62, 50, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#3FBF9A';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Crossed bronze scraper blades
      ctx.strokeStyle = visuals.sharpToolsLevel > 0 ? '#FFF0C8' : '#E8C98A';
      ctx.lineWidth = 2.0 + visuals.sharpToolsRatio * 0.8;
      ctx.beginPath();
      ctx.moveTo(-bladeLen, -bladeLen * 0.7);
      ctx.lineTo(bladeLen, bladeLen * 0.7);
      ctx.moveTo(-bladeLen, bladeLen * 0.7);
      ctx.lineTo(bladeLen, -bladeLen * 0.7);
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 4: Forge (332, 2160) — bellows flanking pump + forge_embers flame + peal_loom harp crown
    if (unlocked.includes('discovery.seal3_broken')) {
      const smelting = sim.snapshot.forge.smeltQueue > 0;
      const heat = Math.min(1, visuals.bellowsRatio * 0.75 + visuals.forgeEmbersRatio * 0.5);
      const pump =
        visuals.bellowsLevel > 0 && !reduceMotion
          ? 0.5 + 0.5 * Math.sin(t * (3.5 + visuals.bellowsRatio * 5))
          : 0.5;
      const flicker = smelting && !reduceMotion ? 0.85 + 0.15 * Math.sin(t * 9) : 1;

      ctx.save();
      ctx.translate(332, 2160);

      if (smelting || heat > 0.1) {
        const gSize = 48 + heat * 26;
        ctx.save();
        ctx.globalAlpha = (smelting ? 0.5 : 0.22) * flicker + heat * 0.2;
        ctx.drawImage(this.textures.warmGlowStamp, -gSize * 0.5, -gSize * 0.5, gSize, gSize);
        ctx.restore();
      }

      // Articulated leather-and-brass bellows on left flank (forge.bellows lvl 1..10)
      if (visuals.bellowsLevel > 0) {
        const bSpread = 4.5 + visuals.bellowsRatio * 4.0 * (0.65 + 0.35 * pump);
        ctx.fillStyle = '#4A2E1B';
        ctx.strokeStyle = '#D6B070';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-13, -1);
        ctx.lineTo(-22 - visuals.bellowsRatio * 4, -bSpread);
        ctx.lineTo(-22 - visuals.bellowsRatio * 4, bSpread);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Crucible silhouette
      ctx.beginPath();
      ctx.moveTo(-13, -12);
      ctx.lineTo(13, -12);
      ctx.lineTo(10, 4);
      ctx.lineTo(15, 11);
      ctx.lineTo(-15, 11);
      ctx.lineTo(-10, 4);
      ctx.closePath();
      ctx.fillStyle = '#1D222E';
      ctx.fill();
      ctx.strokeStyle = smelting ? '#FFD994' : 'rgba(214, 176, 112, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Molten hearth core & rising flame plume
      const coreR = 5.8 + heat * 2.8;
      ctx.beginPath();
      ctx.arc(0, 2, coreR, 0, Math.PI * 2);
      ctx.fillStyle = smelting
        ? `rgba(255, 196, 86, ${0.88 * flicker})`
        : `rgba(242, 169, 59, ${0.25 + heat * 0.45})`;
      ctx.fill();

      // Peal Loom golden harp crown above Forge (forge.peal_loom / forge.accent)
      if (visuals.pealLoom) {
        ctx.strokeStyle = visuals.loomAccent ? '#FFE29E' : '#D6B070';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 15, 8, Math.PI, 0, true);
        ctx.stroke();
        for (let si = -4; si <= 4; si += 4) {
          ctx.beginPath();
          ctx.moveTo(si, 11);
          ctx.lineTo(si, 18);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  drawFont(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const state = sim.snapshot;
    if (!state.lidBroken && state.recastCount === 0) return;
    const x = this.worldWidth * 0.5;
    const y = 8;

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.drawImage(this.textures.glowStamps.sky, x - 48, y - 34, 96, 96);
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#142032';
    ctx.strokeStyle = '#9EE4FF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 40, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const rippleT = reduceMotion ? 0.5 : (elapsedSec * 0.65) % 1;
    ctx.strokeStyle = `rgba(224, 247, 255, ${(1 - rippleT) * 0.7})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 10 + 26 * rippleT, 2.5 + 6.5 * rippleT, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawPylons(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    pylonFlashes: ReadonlyMap<number, number>,
    dragPreview: PylonDragPreview | null,
    selectedPylonID: number | null,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const pylons = sim.snapshot.pylons;
    const radius = sim.content.constants.pylons.radius;

    for (const p of pylons) {
      const isDraggingThis = dragPreview?.pylonID === p.id;
      const pos = isDraggingThis && dragPreview ? dragPreview.position : p.position;
      const flash = pylonFlashes.get(p.id) ?? 0;
      const isSelected = selectedPylonID === p.id;
      const pitch: Pitch = p.outputPitch ?? 'cobalt';
      const color = PITCH_HEX[pitch];
      const inAperture = apertureBoundaryForPosition(pos, sim.snapshot, sim.content) !== undefined;
      const invalid = isDraggingThis && !dragPreview?.valid;

      ctx.save();
      ctx.translate(pos.x, pos.y);

      if (isDraggingThis && dragPreview) {
        ctx.beginPath();
        ctx.arc(0, 0, 170, 0, Math.PI * 2);
        ctx.strokeStyle = invalid ? 'rgba(242, 92, 92, 0.5)' : 'rgba(110, 155, 255, 0.35)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (inAperture) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 169, 59, 0.58)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 5, 0, Math.PI * 2);
        ctx.strokeStyle = '#EDEFF5';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (!invalid) {
        const glowS = radius * (3.4 + visuals.gainCoilRatio * 1.1) * (1 + 0.35 * flash);
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.45 * flash + visuals.gainCoilRatio * 0.14;
        ctx.drawImage(this.textures.glowStamps[pitch], -glowS * 0.5, -glowS * 0.5, glowS, glowS);
        ctx.restore();
      }

      const scale = 1 + 0.16 * flash;
      ctx.scale(scale, scale);

      // Outer beveled bronze-obsidian beacon frame
      ctx.beginPath();
      ctx.moveTo(0, radius + 1.5);
      ctx.lineTo(radius * 0.82, 0);
      ctx.lineTo(0, -radius - 1.5);
      ctx.lineTo(-radius * 0.82, 0);
      ctx.closePath();
      ctx.fillStyle = invalid
        ? 'rgba(242, 92, 92, 0.55)'
        : p.pendingEmissions.length > 0
          ? 'rgba(255, 255, 255, 0.9)'
          : '#161E2E';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = invalid ? '#F25C5C' : '#D6B070';
      ctx.stroke();

      // Gain Coil (pylon.gain_coil lvl 1..8): 1..4 glowing copper/brass induction coils wrapped around pylon
      if (visuals.gainCoilLevel > 0 && !invalid) {
        const coils = Math.min(1 + Math.floor(visuals.gainCoilLevel / 2), 4);
        ctx.strokeStyle = '#F2C16B';
        ctx.lineWidth = 1.3 + visuals.gainCoilRatio * 0.7;
        for (let ci = 0; ci < coils; ci++) {
          const cy = -radius * 0.52 + (ci + 0.5) * ((radius * 1.04) / coils);
          const halfW = radius * (0.76 - Math.abs(cy) / (radius * 1.5));
          ctx.beginPath();
          ctx.moveTo(-halfW - 2.2, cy - 1.2);
          ctx.lineTo(halfW + 2.2, cy + 1.2);
          ctx.stroke();
        }
      }

      // Transposer chromatic prism collar (pylon.transposer)
      if (visuals.transposer && p.outputPitch && !invalid) {
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = PITCH_LIGHT_HEX[p.outputPitch];
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Inner faceted crystal core
      const pulse = reduceMotion ? 1 : 0.92 + 0.12 * Math.sin(elapsedSec * 4 + p.id);
      ctx.beginPath();
      ctx.moveTo(0, radius * 0.55 * pulse);
      ctx.lineTo(radius * 0.42 * pulse, 0);
      ctx.lineTo(0, -radius * 0.55 * pulse);
      ctx.lineTo(-radius * 0.42 * pulse, 0);
      ctx.closePath();
      ctx.fillStyle = invalid ? '#FF8A8A' : color;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Delay Dial (pylon.delay_dial): miniature brass clockwork dial + indicator hand
      if (visuals.delayDial && !invalid) {
        const handAngle = Math.PI * 0.5 - (p.delay / 0.5) * Math.PI * 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
        ctx.fillStyle = '#0D1320';
        ctx.fill();
        ctx.strokeStyle = '#F2DAA8';
        ctx.lineWidth = 1.0;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(handAngle) * 3.4, Math.sin(handAngle) * 3.4);
        ctx.strokeStyle = '#FFD994';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Relay Depth (pylon.relay_depth lvl 1..4): orbiting harmonic satellite pips
      if (visuals.relayDepthLevel > 0 && !invalid) {
        const orbitR = radius + 4.2;
        const baseRot = reduceMotion ? 0 : elapsedSec * 1.4 + p.id;
        ctx.fillStyle = '#90B4FF';
        for (let ri = 0; ri < visuals.relayDepthLevel; ri++) {
          const ang = baseRot + (ri * Math.PI * 2) / visuals.relayDepthLevel;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * orbitR, Math.sin(ang) * orbitR, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }
  }

  drawShards(ctx: CanvasRenderingContext2D, sim: Simulation, interpDT: number): void {
    for (const s of sim.airborneShards) {
      const x = s.position.x + s.velocity.x * interpDT;
      const y = Math.max(0, s.position.y + s.velocity.y * interpDT);
      const size = s.value > 1 ? Math.min(4.8 + Math.log10(s.value) * 2.1, 8.5) : 4.6;
      const spin = (s.id * 1.7 + y * 0.08) % (Math.PI * 2);

      ctx.save();
      ctx.translate(x, y);

      if (s.value > 1) {
        ctx.strokeStyle = `rgba(${PITCH_RGB_STR[s.pitch]}, 0.42)`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-s.velocity.x * 0.025, -s.velocity.y * 0.025);
        ctx.stroke();
      }

      ctx.rotate(spin);
      ctx.beginPath();
      ctx.moveTo(0, size * 0.72);
      ctx.lineTo(size * 0.46, 0);
      ctx.lineTo(0, -size * 0.72);
      ctx.lineTo(-size * 0.46, 0);
      ctx.closePath();
      ctx.fillStyle = PITCH_HEX[s.pitch];
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, size * 0.72);
      ctx.lineTo(-size * 0.46, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fill();

      ctx.restore();
    }
  }

  drawMites(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    for (const m of sim.snapshot.mites) {
      const isStunned = m.state === 'stunned';
      const stepPhase = Math.floor(m.walkPhase * 2) % 2;
      const bob = isStunned ? 0 : stepPhase * 1.5;
      const isClimber = m.role === 'climber';
      const isScraper = m.role === 'scraper';

      const shellLight = isScraper ? '#9EF2D6' : isClimber ? '#FFD994' : '#E2E9F5';
      const shellMid = isScraper ? '#3FBF9A' : isClimber ? '#E3A44E' : '#9AA9C2';
      const shellDark = isScraper ? '#185442' : isClimber ? '#6E4614' : '#3E4B63';

      ctx.save();
      ctx.translate(m.x, m.y + 4.5 + bob);
      if (isStunned) {
        ctx.rotate(Math.sin(m.stunRemaining * 42) * 0.45);
        ctx.globalAlpha = 0.7;
      }

      // Humming Mites (mite.humming_mites lvl 1..5): soft pulsing harmonic aura around Carriers
      if (!isStunned && !isClimber && !isScraper && visuals.hummingMitesLevel > 0) {
        const pulse = reduceMotion ? 0.8 : 0.75 + 0.25 * Math.sin(elapsedSec * 5 + m.id);
        ctx.beginPath();
        ctx.arc(0, 0, 5.8 + visuals.hummingMitesRatio * 2.8, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(242, 198, 108, ${(0.22 + visuals.hummingMitesRatio * 0.42) * pulse})`;
        ctx.lineWidth = 0.9 + visuals.hummingMitesRatio * 0.5;
        ctx.stroke();
      }

      // Quick Feet (mite.quick_feet lvl 1..20): brass-shod legs + tiny speed wisps at higher levels
      const legLen = 2.0 + visuals.quickFeetRatio * 1.4;
      ctx.strokeStyle = visuals.quickFeetLevel > 0 ? '#E8C98A' : shellDark;
      ctx.lineWidth = 1.0 + visuals.quickFeetRatio * 0.4;
      const legShift = stepPhase === 0 ? 1.3 : -1.3;
      ctx.beginPath();
      ctx.moveTo(-2.5, -2.5);
      ctx.lineTo(-4.0 - visuals.quickFeetRatio * 0.8, -2.6 - legLen + legShift * 0.4);
      ctx.moveTo(2.5, -2.5);
      ctx.lineTo(4.0 + visuals.quickFeetRatio * 0.8, -2.6 - legLen - legShift * 0.4);
      ctx.stroke();

      if (!isStunned && !reduceMotion && visuals.quickFeetLevel >= 5 && m.state !== 'scraping') {
        ctx.strokeStyle = `rgba(237, 239, 245, ${0.18 + visuals.quickFeetRatio * 0.28})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-6.2, -1.8);
        ctx.lineTo(-9.2 - visuals.quickFeetRatio * 2.5, -1.8);
        ctx.stroke();
      }

      // Deep Pockets (mite.deep_pockets lvl 1..15): expanding brass-clasped satchel on back
      if (visuals.deepPocketsLevel > 0) {
        const packW = 2.2 + visuals.deepPocketsRatio * 2.4;
        const packH = 2.8 + visuals.deepPocketsRatio * 2.2;
        ctx.fillStyle = '#6B4922';
        ctx.strokeStyle = '#E8C98A';
        ctx.lineWidth = 0.7;
        ctx.fillRect(-4.0 - packW * 0.65, -packH * 0.5, packW, packH);
        ctx.strokeRect(-4.0 - packW * 0.65, -packH * 0.5, packW, packH);
      }

      // Expressive antennae
      ctx.beginPath();
      ctx.moveTo(-1.8, 3.3);
      ctx.lineTo(-4.2, 7.2);
      ctx.moveTo(1.8, 3.3);
      ctx.lineTo(4.2, 7.2);
      ctx.strokeStyle = shellLight;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Shaded rounded metallic-chitin carapace
      const bodyGrad = ctx.createRadialGradient(-1.4, 1.5, 0.5, 0, 0, 4.4);
      bodyGrad.addColorStop(0, shellLight);
      bodyGrad.addColorStop(0.55, shellMid);
      bodyGrad.addColorStop(1, shellDark);
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Lichen Diet (mite.lichen_diet lvl 1..10): emerald bioluminescent dorsal glow stripes
      if (visuals.lichenDietLevel > 0) {
        ctx.strokeStyle = `rgba(124, 240, 160, ${0.38 + visuals.lichenDietRatio * 0.55})`;
        ctx.lineWidth = 0.9 + visuals.lichenDietRatio * 0.7;
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, Math.PI * 0.25, Math.PI * 0.75);
        ctx.stroke();
      }

      // Earmuffs (mite.earmuffs lvl 1..6): curved brass headband + progressively thicker acoustic ear-cups
      if (visuals.earmuffsLevel > 0) {
        const er = visuals.earmuffsRatio;
        const cupR = 1.2 + er * 1.5;
        // Curved headband over top of carapace
        ctx.beginPath();
        ctx.arc(0, 0.3, 4.4 + er * 0.5, 0.15, Math.PI - 0.15);
        ctx.strokeStyle = '#E8C98A';
        ctx.lineWidth = 0.9 + er * 0.5;
        ctx.stroke();
        // Left & right insulated ear-cups
        ctx.fillStyle = '#3B2818';
        ctx.strokeStyle = '#F2C16B';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.arc(-4.3 - er * 0.4, 0.2, cupR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(4.3 + er * 0.4, 0.2, cupR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Climbing Claws (mite.climbing_claws): golden grappling pitons on Climber Mites
      if (isClimber && visuals.climbingClaws) {
        ctx.strokeStyle = '#FFD994';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(3.2, -1.8);
        ctx.lineTo(6.2, -0.4);
        ctx.lineTo(5.6, -2.8);
        ctx.stroke();
      }

      // Sharp Tools (scraper.sharp_tools lvl 1..8): twin gleaming bronze scraper blades on Scraper Mites
      if (isScraper && visuals.sharpToolsLevel > 0) {
        const bLen = 2.8 + visuals.sharpToolsRatio * 3.4;
        ctx.strokeStyle = '#FFF0C8';
        ctx.lineWidth = 1.1 + visuals.sharpToolsRatio * 0.5;
        ctx.beginPath();
        ctx.moveTo(3.2, 1.5);
        ctx.lineTo(3.2 + bLen, 2.8);
        ctx.moveTo(3.2, -1.2);
        ctx.lineTo(3.2 + bLen, -2.2);
        ctx.stroke();
      }

      // Tiny glowing eyes
      ctx.fillStyle = '#0D1119';
      ctx.fillRect(-2.0, 0.4, 1.1, 1.1);
      ctx.fillRect(0.9, 0.4, 1.1, 1.1);

      if (m.state === 'scraping' && m.scrapeProgress > 0) {
        ctx.beginPath();
        ctx.arc(
          0,
          0,
          7.2,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * Math.min(m.scrapeProgress, 1)
        );
        ctx.strokeStyle = '#9EF2D6';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      if (m.carriedPitch && m.carriedAmount > 0) {
        const carryScale = 1 + visuals.deepPocketsRatio * 0.35;
        ctx.beginPath();
        ctx.moveTo(0, 7.0 + 2.8 * carryScale);
        ctx.lineTo(2.6 * carryScale, 7.0);
        ctx.lineTo(0, 7.0 - 2.6 * carryScale);
        ctx.lineTo(-2.6 * carryScale, 7.0);
        ctx.closePath();
        ctx.fillStyle = PITCH_HEX[m.carriedPitch];
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  drawSecondaryBells(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    secondaryBellRecoils: ReadonlyMap<number, number>
  ): void {
    const bbRatio = visuals.brightBronzeRatio;

    for (const bell of sim.snapshot.secondaryBells) {
      const recoil = secondaryBellRecoils.get(bell.id) ?? 0;
      const isSettling = bell.retuneDullRemaining > 0;
      const isLeft = bell.position.x < this.worldWidth * 0.5;

      ctx.save();
      ctx.translate(bell.position.x, bell.position.y + 18);

      // Stone/brass wall bracket arm
      ctx.strokeStyle = visuals.brightBronzeLevel > 0 ? '#D6B070' : '#6B5638';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(isLeft ? -22 : 22, 16);
      ctx.lineTo(0, 16);
      ctx.lineTo(0, 12);
      ctx.stroke();

      // Pitch halo stamp (brightens with Bright Bronze)
      const haloS = 54 + 18 * recoil + bbRatio * 18;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.4 * recoil + bbRatio * 0.16;
      ctx.drawImage(this.textures.glowStamps[bell.pitch], -haloS * 0.5, -haloS * 0.5, haloS, haloS);
      ctx.restore();

      const scale = 1 + 0.12 * recoil;
      ctx.scale(scale, scale);
      if (isSettling) ctx.globalAlpha = 0.65;

      // Cast-alloy bell body gilded progressively by forge.bright_bronze (lvl 1..15)
      ctx.beginPath();
      ctx.moveTo(-14.5, -12);
      ctx.quadraticCurveTo(-12.5, 7, 0, 14.5);
      ctx.quadraticCurveTo(12.5, 7, 14.5, -12);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-14, 0, 14, 0);
      grad.addColorStop(0, PITCH_DARK_HEX[bell.pitch]);
      grad.addColorStop(0.32, bbRatio > 0.35 ? '#FFF2C8' : PITCH_LIGHT_HEX[bell.pitch]);
      grad.addColorStop(0.65, PITCH_HEX[bell.pitch]);
      grad.addColorStop(1, PITCH_DARK_HEX[bell.pitch]);
      ctx.fillStyle = grad;
      ctx.fill();

      // Bright Bronze golden lip & rim bands (forge.bright_bronze lvl 1..15)
      if (visuals.brightBronzeLevel > 0) {
        ctx.fillStyle = `rgba(255, 224, 152, ${0.45 + bbRatio * 0.5})`;
        ctx.fillRect(-15.0, -12.8 - bbRatio * 1.4, 30.0, 1.8 + bbRatio * 1.8);
      }

      ctx.strokeStyle = bbRatio > 0.4 ? '#FFE4A8' : 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.4 + bbRatio * 0.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-12.5, -8.5);
      ctx.lineTo(12.5, -8.5);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Clapper
      ctx.beginPath();
      ctx.arc(recoil * 2.5, -14, 3.2 + bbRatio * 1.0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.restore();
    }
  }

  drawGreatBell(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    visuals: VisualUpgradeState,
    bellRecoil: number,
    bellTrueFlash: number
  ): void {
    const bellX = sim.content.constants.world.bellX;
    const bellY = 30;
    const dampening = Math.min(Math.max(sim.pileDampeningFactor, 0.25), 1.0);
    const strikerUnlocked = sim.stats.isUnlocked('feature.striker');
    const beatProgress = sim.strikerBeatProgress;
    const pitch = sim.snapshot.greatBellPitch;
    const pitchColor = PITCH_HEX[pitch];
    const pitchLight = PITCH_LIGHT_HEX[pitch];
    const isSettling = sim.snapshot.retuneDullRemaining > 0;

    // Visual progression metrics
    const mouthFlare = 1 + visuals.broadMouthRatio * 0.16; // tuning.broad_mouth (0..5)
    const halfMouth = 27 * mouthFlare;
    const lipThick =
      visuals.bronzeLipLevel > 0 ? 1.8 + visuals.bronzeLipRatio * 4.2 : 0; // bell.bronze_lip (1..12)
    const lipFlare = visuals.bronzeLipLevel > 0 ? 1.2 + visuals.bronzeLipRatio * 3.8 : 0;
    const clapperR = 4.2 + visuals.clapperRatio * 4.0; // bell.heavier_clapper (0..30)

    ctx.save();
    ctx.translate(bellX, bellY);

    // 1. Bell Stand (bell.bell_stand lvl 1..10): low basalt plinth -> multi-tier arched stone-and-brass pedestal
    if (visuals.bellStandLevel > 0) {
      const sr = visuals.bellStandRatio;
      const standW = 30 + sr * 14;
      const standH = 5 + sr * 10;
      const standY = -30;

      // Base stone plinth
      ctx.fillStyle = '#18202E';
      ctx.strokeStyle = `rgba(214, 176, 112, ${0.42 + sr * 0.45})`;
      ctx.lineWidth = 1.2 + sr * 0.5;
      ctx.fillRect(-standW, standY, standW * 2, standH);
      ctx.strokeRect(-standW, standY, standW * 2, standH);

      // Upper stepped cradle & side support pillars from lvl 4+
      if (visuals.bellStandLevel >= 4) {
        const pillarH = 12 + sr * 18;
        ctx.fillStyle = '#202A3C';
        ctx.fillRect(-standW + 3, standY + standH, 5.5, pillarH);
        ctx.fillRect(standW - 8.5, standY + standH, 5.5, pillarH);
        ctx.strokeStyle = 'rgba(242, 218, 168, 0.5)';
        ctx.lineWidth = 1.0;
        ctx.strokeRect(-standW + 3, standY + standH, 5.5, pillarH);
        ctx.strokeRect(standW - 8.5, standY + standH, 5.5, pillarH);
      }

      // Carved acoustic arch cutout in pedestal at lvl 7+
      if (visuals.bellStandLevel >= 7) {
        ctx.fillStyle = '#0A0E16';
        ctx.beginPath();
        ctx.arc(0, standY, 11 + sr * 4, 0, Math.PI, false);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(242, 218, 168, 0.55)';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
    }

    // 2. Striker True-Strike beat convergence halo + Steady Hand caliper brackets (striker.steady_hand lvl 1..4)
    if (strikerUnlocked) {
      const ringRadius = 58 - 22 * beatProgress;
      ctx.beginPath();
      ctx.arc(0, 2, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(248, 224, 174, ${0.18 + 0.68 * beatProgress})`;
      ctx.lineWidth = 1.6 + 1.1 * beatProgress;
      ctx.stroke();

      if (visuals.steadyHandLevel > 0) {
        const arcSpan = 0.22 + visuals.steadyHandRatio * 0.42;
        ctx.strokeStyle = `rgba(255, 224, 148, ${0.55 + 0.35 * beatProgress})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 2, 36, Math.PI * 0.5 - arcSpan, Math.PI * 0.5 + arcSpan);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 2, 36, -Math.PI * 0.5 - arcSpan, -Math.PI * 0.5 + arcSpan);
        ctx.stroke();
      }
    }

    // 3. Soft pitch-tuned aura behind the bell
    const haloSize = 104 + 28 * bellRecoil + 34 * bellTrueFlash + visuals.resoundingRimRatio * 20;
    ctx.save();
    ctx.globalAlpha = 0.2 + 0.35 * bellRecoil + 0.42 * bellTrueFlash;
    ctx.drawImage(
      this.textures.glowStamps[pitch],
      -haloSize * 0.5,
      2 - haloSize * 0.5,
      haloSize,
      haloSize
    );
    ctx.restore();

    const scale = 1 + 0.14 * bellRecoil;
    ctx.scale(scale, scale);
    ctx.globalAlpha = (0.55 + 0.45 * dampening) * (isSettling ? 0.68 : 1.0);

    // 4. Crown hanging yoke (+ Sympathetic Stone mineral glow veins)
    ctx.fillStyle = '#7A5928';
    ctx.strokeStyle =
      visuals.sympatheticLevel > 0 ? pitchLight : '#E8C98A';
    ctx.lineWidth = 1.2 + visuals.sympatheticRatio * 1.1;
    ctx.beginPath();
    ctx.arc(0, 26.5, 5.2 + visuals.sympatheticRatio * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 5. Great Bell silhouette path (flares subtly with tuning.broad_mouth)
    const traceBell = () => {
      ctx.beginPath();
      ctx.moveTo(-halfMouth, -19);
      ctx.quadraticCurveTo(-halfMouth * 0.85, -1, -16.5, 12.5);
      ctx.quadraticCurveTo(-11.5, 26, 0, 26);
      ctx.quadraticCurveTo(11.5, 26, 16.5, 12.5);
      ctx.quadraticCurveTo(halfMouth * 0.85, -1, halfMouth, -19);
      ctx.closePath();
    };

    traceBell();
    const bronzeGrad = ctx.createLinearGradient(-halfMouth, 0, halfMouth, 0);
    bronzeGrad.addColorStop(0, '#5E411B');
    bronzeGrad.addColorStop(0.24, '#C69952');
    bronzeGrad.addColorStop(0.42, '#FCE5B4');
    bronzeGrad.addColorStop(0.62, '#C89B54');
    bronzeGrad.addColorStop(0.86, '#7E5A28');
    bronzeGrad.addColorStop(1, '#4A3112');
    ctx.fillStyle = bronzeGrad;
    ctx.fill();

    if (this.textures.bronzePattern) {
      ctx.save();
      traceBell();
      ctx.clip();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = this.textures.bronzePattern;
      ctx.fillRect(-halfMouth - 4, -24, (halfMouth + 4) * 2, 56);

      // Vertical specular highlight rib
      ctx.globalAlpha = 0.35 + 0.35 * bellTrueFlash;
      ctx.fillStyle = '#FFF7DF';
      ctx.beginPath();
      ctx.ellipse(-7, 4, 3.2, 16, 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Resounding Rim (bell.resounding_rim lvl 1..6): glowing upper shoulder harmonic band
      if (visuals.resoundingRimLevel > 0) {
        const rr = visuals.resoundingRimRatio;
        ctx.globalAlpha = 0.55 + rr * 0.4 + bellTrueFlash * 0.3;
        ctx.strokeStyle = pitchLight;
        ctx.lineWidth = 1.6 + rr * 2.6;
        ctx.beginPath();
        ctx.moveTo(-18, 10.5);
        ctx.quadraticCurveTo(0, 8.2, 18, 10.5);
        ctx.stroke();
      } else {
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = 'rgba(255, 240, 200, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-16, 11);
        ctx.quadraticCurveTo(0, 9.5, 16, 11);
        ctx.stroke();
      }

      // Lower sound-bow resonance fillet
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = pitchColor;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-halfMouth * 0.9, -13);
      ctx.quadraticCurveTo(0, -16, halfMouth * 0.9, -13);
      ctx.stroke();

      ctx.restore();
    }

    // Outer resonant rim stroke
    traceBell();
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = bellTrueFlash > 0.2 ? '#FFFFFF' : pitchLight;
    ctx.stroke();

    // 6. Bronze Lip (bell.bronze_lip lvl 1..12): thin hammered flange at lvl 1 -> thick flared burnished lip at lvl 12
    if (visuals.bronzeLipLevel > 0) {
      const lipLeft = -(halfMouth + lipFlare);
      const lipRight = halfMouth + lipFlare;
      const lipTop = -17.5;
      const lipBot = lipTop - lipThick;

      const lipGrad = ctx.createLinearGradient(lipLeft, 0, lipRight, 0);
      lipGrad.addColorStop(0, '#6E4818');
      lipGrad.addColorStop(0.25, '#E4B86A');
      lipGrad.addColorStop(0.45, '#FFF3CF');
      lipGrad.addColorStop(0.7, '#D4A14E');
      lipGrad.addColorStop(1, '#5A3A12');

      ctx.beginPath();
      ctx.moveTo(lipLeft, lipBot + lipThick * 0.35);
      ctx.quadraticCurveTo(0, lipBot - lipThick * 0.45, lipRight, lipBot + lipThick * 0.35);
      ctx.lineTo(lipRight - lipFlare * 0.35, lipTop);
      ctx.quadraticCurveTo(0, lipTop - 1.8, lipLeft + lipFlare * 0.35, lipTop);
      ctx.closePath();
      ctx.fillStyle = lipGrad;
      ctx.fill();
      ctx.strokeStyle = '#FFF0C2';
      ctx.lineWidth = 0.9 + visuals.bronzeLipRatio * 0.6;
      ctx.stroke();
    }

    // 7. Articulated Clapper (bell.heavier_clapper lvl 0..30 + bell.twin_strike double-clapper)
    const clapperX = Math.sin(bellRecoil * Math.PI * 2.5) * 4.2;
    const clapperY = -19.5 - lipThick * 0.72;

    const drawClapperBall = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      const clapGrad = ctx.createRadialGradient(cx - r * 0.3, cy + r * 0.3, r * 0.15, cx, cy, r);
      clapGrad.addColorStop(0, '#FFFFFF');
      clapGrad.addColorStop(0.45, pitchColor);
      clapGrad.addColorStop(1, PITCH_DARK_HEX[pitch]);
      ctx.fillStyle = clapGrad;
      ctx.fill();

      // Heavier Clapper cast-bronze striker band appears from lvl 4+
      if (visuals.clapperLevel >= 4) {
        ctx.strokeStyle = '#F2DAA8';
        ctx.lineWidth = 0.9 + visuals.clapperRatio * 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.92, -0.35, Math.PI + 0.35);
        ctx.stroke();
      }
    };

    if (visuals.twinStrike) {
      const twinR = Math.max(3.8, clapperR * 0.76);
      drawClapperBall(clapperX - twinR * 0.95, clapperY, twinR);
      drawClapperBall(clapperX + twinR * 0.95, clapperY, twinR);
    } else {
      drawClapperBall(clapperX, clapperY, clapperR);
    }

    ctx.restore();
  }
}
