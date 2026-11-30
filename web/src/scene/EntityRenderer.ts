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
        ctx.quadraticCurveTo(edgeX + dir * bulge, by, edgeX - dir * 1, y0 + (k + 1) * (segH / bumps));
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

    // Determine dominant pitch for the overall pile sheen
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

    // Rich vertical crystalline strata gradient
    const pileGrad = ctx.createLinearGradient(0, 0, 0, Math.max(maxH, 8));
    pileGrad.addColorStop(0, PITCH_DARK_HEX[dominantPitch]);
    pileGrad.addColorStop(0.55, `rgba(${PITCH_RGB_STR[dominantPitch]}, 0.85)`);
    pileGrad.addColorStop(1, PITCH_LIGHT_HEX[dominantPitch]);
    ctx.fillStyle = pileGrad;
    ctx.fill();

    // Per-bin multi-pitch crystalline facets inside the pile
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

      // Tiny specular crystal glint near ridge
      if (h > 4 && hash2(i, 3, 773) > 0.45) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillRect(bx - 0.8, h * 0.72, 1.6, 1.6);
      }
    }
    ctx.restore();

    // Crisp luminous ridge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  drawStructureFixtures(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    elapsedSec: number,
    reduceMotion: boolean
  ): void {
    const unlocked = sim.snapshot.unlockedDiscoveries;
    const t = reduceMotion ? 0 : elapsedSec;

    // Chamber 1: Mite Burrow (88, 0) — Arched stone tunnel with warm subterranean glow
    if (unlocked.includes('discovery.mite_burrow')) {
      ctx.save();
      ctx.translate(88, 0);
      // Warm interior glow
      const glow = ctx.createRadialGradient(0, 4, 2, 0, 4, 18);
      glow.addColorStop(0, 'rgba(242, 169, 59, 0.45)');
      glow.addColorStop(1, 'rgba(242, 169, 59, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 4, 18, 0, Math.PI, false);
      ctx.fill();

      // Carved stone archway rim
      ctx.beginPath();
      ctx.arc(0, 0, 15.5, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = '#222B3A';
      ctx.fill();
      ctx.strokeStyle = 'rgba(214, 176, 112, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Dark tunnel recess
      ctx.beginPath();
      ctx.arc(0, 0, 11.5, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = '#070A10';
      ctx.fill();

      // Tiny warm burrow lantern dot
      ctx.fillStyle = '#F2C16B';
      ctx.beginPath();
      ctx.arc(0, 8, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Chamber 1: Striker Arm (278, 30) — Articulated bronze pendulum & hammer head
    if (unlocked.includes('discovery.striker_arm')) {
      const built = sim.stats.isUnlocked('feature.striker');
      const swing = built ? Math.sin(sim.strikerBeatProgress * Math.PI * 2) * 0.28 : 0;
      ctx.save();
      ctx.translate(278, 30);

      // Stone pedestal mount
      ctx.fillStyle = '#1B2330';
      ctx.fillRect(-7, -22, 14, 10);
      ctx.strokeStyle = 'rgba(214, 176, 112, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-7, -22, 14, 10);

      // Pivoting brass arm
      ctx.rotate(swing);
      ctx.strokeStyle = built ? '#D6B070' : 'rgba(214, 176, 112, 0.38)';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(-22, 7);
      ctx.stroke();

      // Hammer head at tip
      ctx.save();
      ctx.translate(-22, 7);
      ctx.rotate(-0.6);
      ctx.fillStyle = built ? '#F2DAA8' : 'rgba(242, 218, 168, 0.4)';
      ctx.fillRect(-5, -3, 10, 6);
      ctx.strokeStyle = '#6E4C20';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-5, -3, 10, 6);
      ctx.restore();

      // Gear pivot hub
      ctx.beginPath();
      ctx.arc(0, -14, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = built ? '#D6B070' : 'rgba(214, 176, 112, 0.4)';
      ctx.fill();
      ctx.strokeStyle = '#F8E7C0';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 1: Polishing Rig (10, 325) — Brass wall rail & spinning buffing wheel
    if (unlocked.includes('discovery.polishing_rig')) {
      const polished = sim.stats.isUnlocked('feature.echo_order1');
      ctx.save();
      ctx.translate(10, 325);
      // Brass rail mount
      ctx.fillStyle = polished ? '#C8A05E' : 'rgba(200, 160, 94, 0.38)';
      ctx.fillRect(-2, -17, 6, 34);
      // Spinning buffing wheel
      ctx.save();
      ctx.translate(6, 0);
      ctx.rotate(polished ? t * 3.5 : 0);
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = polished ? 'rgba(237, 239, 245, 0.85)' : 'rgba(237, 239, 245, 0.3)';
      ctx.fill();
      ctx.strokeStyle = '#D6B070';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // Wheel spokes
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(0, -4);
      ctx.lineTo(0, 4);
      ctx.strokeStyle = 'rgba(20, 26, 36, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // Chamber 2: Tuning Hall (58, 760) & Listening Post (332, 760)
    if (unlocked.includes('discovery.seal1_broken')) {
      // Tuning Hall — Carved plinth + resonant brass tuning fork
      const pitchHex = PITCH_HEX[sim.snapshot.greatBellPitch];
      ctx.save();
      ctx.translate(58, 760);
      // Plinth
      ctx.fillStyle = '#1B2230';
      ctx.fillRect(-13, -18, 26, 7);
      ctx.strokeStyle = 'rgba(214, 176, 112, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-13, -18, 26, 7);

      // Subtle glow stamp
      const stamp = this.textures.glowStamps[sim.snapshot.greatBellPitch];
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(stamp, -20, -14, 40, 40);
      ctx.restore();

      // Tuning fork
      ctx.strokeStyle = pitchHex;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(0, 0);
      ctx.moveTo(-7.5, 15);
      ctx.lineTo(-7.5, 2);
      ctx.quadraticCurveTo(-7.5, -2.5, 0, -2.5);
      ctx.quadraticCurveTo(7.5, -2.5, 7.5, 2);
      ctx.lineTo(7.5, 15);
      ctx.stroke();
      ctx.restore();

      // Listening Post — Brass acoustic dish + concentric Hum meter rings
      ctx.save();
      ctx.translate(332, 760);
      const hum = sim.snapshot.humLevel;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 169, 59, ${0.1 + 0.35 * hum})`;
      ctx.fill();
      ctx.strokeStyle = hum >= 0.99 ? '#FFD994' : 'rgba(214, 176, 112, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Inner acoustic ring
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, hum));
      ctx.strokeStyle = '#F2A93B';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD994';
      ctx.fill();
      ctx.restore();
    }

    // Chamber 3: Pylon Workshop (58, 1460) — Crystal lathe & floating cobalt prism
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

    // Chamber 4: Scraper Den (58, 2160) — Mossy alcove & crossed bronze scrapers
    if (unlocked.includes('discovery.first_moss')) {
      ctx.save();
      ctx.translate(58, 2160);
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(24, 62, 50, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#3FBF9A';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Crossed bronze blades
      ctx.strokeStyle = '#E8C98A';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-7, -5);
      ctx.lineTo(7, 5);
      ctx.moveTo(-7, 5);
      ctx.lineTo(7, -5);
      ctx.stroke();
      ctx.restore();
    }

    // Chamber 4: Forge (332, 2160) — Stone crucible & glowing molten alloy hearth
    if (unlocked.includes('discovery.seal3_broken')) {
      const smelting = sim.snapshot.forge.smeltQueue > 0;
      const flicker = smelting && !reduceMotion ? 0.85 + 0.15 * Math.sin(t * 9) : 1;
      ctx.save();
      ctx.translate(332, 2160);

      if (smelting) {
        ctx.save();
        ctx.globalAlpha = 0.45 * flicker;
        ctx.drawImage(this.textures.warmGlowStamp, -26, -24, 52, 52);
        ctx.restore();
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

      // Molten hearth core
      ctx.beginPath();
      ctx.arc(0, 2, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = smelting
        ? `rgba(255, 186, 72, ${0.85 * flicker})`
        : 'rgba(242, 169, 59, 0.25)';
      ctx.fill();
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

    // Carved obsidian & sky-luminous basin beneath the Great Bell
    ctx.fillStyle = '#142032';
    ctx.strokeStyle = '#9EE4FF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 40, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gentle expanding water ripple inside the basin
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

      // Drag ghost reach ring
      if (isDraggingThis && dragPreview) {
        ctx.beginPath();
        ctx.arc(0, 0, 170, 0, Math.PI * 2);
        ctx.strokeStyle = invalid ? 'rgba(242, 92, 92, 0.5)' : 'rgba(110, 155, 255, 0.35)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Aperture bypass aureole
      if (inAperture) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 169, 59, 0.58)';
        ctx.lineWidth = 1.6;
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

      // Soft cached halo stamp
      if (!invalid) {
        const glowS = (radius * 3.4) * (1 + 0.35 * flash);
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.45 * flash;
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

      // Inner faceted crystal core
      const pulse = reduceMotion ? 1 : 0.92 + 0.12 * Math.sin(elapsedSec * 4 + p.id);
      ctx.beginPath();
      ctx.moveTo(0, radius * 0.58 * pulse);
      ctx.lineTo(radius * 0.44 * pulse, 0);
      ctx.lineTo(0, -radius * 0.58 * pulse);
      ctx.lineTo(-radius * 0.44 * pulse, 0);
      ctx.closePath();
      ctx.fillStyle = invalid ? '#FF8A8A' : color;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 0.9;
      ctx.stroke();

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

      // Subtle motion glint for high-value shards
      if (s.value > 1) {
        ctx.strokeStyle = `rgba(${PITCH_RGB_STR[s.pitch]}, 0.42)`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-s.velocity.x * 0.025, -s.velocity.y * 0.025);
        ctx.stroke();
      }

      ctx.rotate(spin);
      // Faceted diamond splinter
      ctx.beginPath();
      ctx.moveTo(0, size * 0.72);
      ctx.lineTo(size * 0.46, 0);
      ctx.lineTo(0, -size * 0.72);
      ctx.lineTo(-size * 0.46, 0);
      ctx.closePath();
      ctx.fillStyle = PITCH_HEX[s.pitch];
      ctx.fill();

      // Bright top-left splinter facet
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

  drawMites(ctx: CanvasRenderingContext2D, sim: Simulation): void {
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

      // Tiny animated legs
      ctx.strokeStyle = shellDark;
      ctx.lineWidth = 1.0;
      const legShift = stepPhase === 0 ? 1.2 : -1.2;
      ctx.beginPath();
      ctx.moveTo(-2.5, -2.5);
      ctx.lineTo(-4.0, -4.6 + legShift * 0.4);
      ctx.moveTo(2.5, -2.5);
      ctx.lineTo(4.0, -4.6 - legShift * 0.4);
      ctx.stroke();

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

      // Tiny glowing eyes
      ctx.fillStyle = '#0D1119';
      ctx.fillRect(-2.0, 0.4, 1.1, 1.1);
      ctx.fillRect(0.9, 0.4, 1.1, 1.1);

      // Scraping progress ring
      if (m.state === 'scraping' && m.scrapeProgress > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, 7.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(m.scrapeProgress, 1));
        ctx.strokeStyle = '#9EF2D6';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Carried faceted shard above the mite
      if (m.carriedPitch && m.carriedAmount > 0) {
        ctx.beginPath();
        ctx.moveTo(0, 9.8);
        ctx.lineTo(2.6, 7.0);
        ctx.lineTo(0, 4.4);
        ctx.lineTo(-2.6, 7.0);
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
    secondaryBellRecoils: ReadonlyMap<number, number>
  ): void {
    for (const bell of sim.snapshot.secondaryBells) {
      const recoil = secondaryBellRecoils.get(bell.id) ?? 0;
      const isSettling = bell.retuneDullRemaining > 0;
      const isLeft = bell.position.x < this.worldWidth * 0.5;

      ctx.save();
      ctx.translate(bell.position.x, bell.position.y + 18);

      // Stone wall bracket arm
      ctx.strokeStyle = '#6B5638';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(isLeft ? -22 : 22, 16);
      ctx.lineTo(0, 16);
      ctx.lineTo(0, 12);
      ctx.stroke();

      // Pitch halo stamp
      const haloS = 54 + 18 * recoil;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.4 * recoil;
      ctx.drawImage(this.textures.glowStamps[bell.pitch], -haloS * 0.5, -haloS * 0.5, haloS, haloS);
      ctx.restore();

      const scale = 1 + 0.12 * recoil;
      ctx.scale(scale, scale);
      if (isSettling) ctx.globalAlpha = 0.65;

      // Cast-alloy bell body with horizontal metallic gradient
      ctx.beginPath();
      ctx.moveTo(-14.5, -12);
      ctx.quadraticCurveTo(-12.5, 7, 0, 14.5);
      ctx.quadraticCurveTo(12.5, 7, 14.5, -12);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-14, 0, 14, 0);
      grad.addColorStop(0, PITCH_DARK_HEX[bell.pitch]);
      grad.addColorStop(0.35, PITCH_LIGHT_HEX[bell.pitch]);
      grad.addColorStop(0.7, PITCH_HEX[bell.pitch]);
      grad.addColorStop(1, PITCH_DARK_HEX[bell.pitch]);
      ctx.fillStyle = grad;
      ctx.fill();

      // Engraved rim band
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-12.5, -8.5);
      ctx.lineTo(12.5, -8.5);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Clapper
      ctx.beginPath();
      ctx.arc(recoil * 2.5, -14, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.restore();
    }
  }

  drawGreatBell(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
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

    ctx.save();
    ctx.translate(bellX, bellY);

    // Striker True-Strike beat convergence halo
    if (strikerUnlocked) {
      const ringRadius = 58 - 22 * beatProgress;
      ctx.beginPath();
      ctx.arc(0, 2, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(248, 224, 174, ${0.18 + 0.68 * beatProgress})`;
      ctx.lineWidth = 1.6 + 1.1 * beatProgress;
      ctx.stroke();
    }

    // Soft pitch-tuned aura behind the bell
    const haloSize = 104 + 28 * bellRecoil + 34 * bellTrueFlash;
    ctx.save();
    ctx.globalAlpha = 0.2 + 0.35 * bellRecoil + 0.42 * bellTrueFlash;
    ctx.drawImage(this.textures.glowStamps[pitch], -haloSize * 0.5, 2 - haloSize * 0.5, haloSize, haloSize);
    ctx.restore();

    const scale = 1 + 0.14 * bellRecoil;
    ctx.scale(scale, scale);
    ctx.globalAlpha = (0.55 + 0.45 * dampening) * (isSettling ? 0.68 : 1.0);

    // Crown hanging yoke at top of the Great Bell
    ctx.fillStyle = '#7A5928';
    ctx.strokeStyle = '#E8C98A';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 26.5, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Great Bell silhouette path
    const traceBell = () => {
      ctx.beginPath();
      ctx.moveTo(-27, -19);
      ctx.quadraticCurveTo(-23, -1, -16.5, 12.5);
      ctx.quadraticCurveTo(-11.5, 26, 0, 26);
      ctx.quadraticCurveTo(11.5, 26, 16.5, 12.5);
      ctx.quadraticCurveTo(23, -1, 27, -19);
      ctx.closePath();
    };

    // Hammered-bronze metallic shading
    traceBell();
    const bronzeGrad = ctx.createLinearGradient(-27, 0, 27, 0);
    bronzeGrad.addColorStop(0, '#5E411B');
    bronzeGrad.addColorStop(0.24, '#C69952');
    bronzeGrad.addColorStop(0.42, '#FCE5B4');
    bronzeGrad.addColorStop(0.62, '#C89B54');
    bronzeGrad.addColorStop(0.86, '#7E5A28');
    bronzeGrad.addColorStop(1, '#4A3112');
    ctx.fillStyle = bronzeGrad;
    ctx.fill();

    // Subtle hammered bronze texture overlay clipped to bell
    if (this.textures.bronzePattern) {
      ctx.save();
      traceBell();
      ctx.clip();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = this.textures.bronzePattern;
      ctx.fillRect(-30, -24, 60, 56);

      // Vertical specular highlight rib
      ctx.globalAlpha = 0.35 + 0.35 * bellTrueFlash;
      ctx.fillStyle = '#FFF7DF';
      ctx.beginPath();
      ctx.ellipse(-7, 4, 3.2, 16, 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Cast acoustic bands (sound-bow & shoulder fillets)
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = pitchColor;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-24, -13);
      ctx.quadraticCurveTo(0, -16, 24, -13);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 240, 200, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-16, 11);
      ctx.quadraticCurveTo(0, 9.5, 16, 11);
      ctx.stroke();

      ctx.restore();
    }

    // Outer resonant rim stroke
    traceBell();
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = bellTrueFlash > 0.2 ? '#FFFFFF' : pitchLight;
    ctx.stroke();

    // Articulated clapper sphere beneath sound-bow
    const clapperX = Math.sin(bellRecoil * Math.PI * 2.5) * 4.2;
    ctx.beginPath();
    ctx.arc(clapperX, -19.5, 5.0, 0, Math.PI * 2);
    const clapGrad = ctx.createRadialGradient(clapperX - 1.5, -18, 0.8, clapperX, -19.5, 5.2);
    clapGrad.addColorStop(0, '#FFFFFF');
    clapGrad.addColorStop(0.45, pitchColor);
    clapGrad.addColorStop(1, PITCH_DARK_HEX[pitch]);
    ctx.fillStyle = clapGrad;
    ctx.fill();

    ctx.restore();
  }
}
