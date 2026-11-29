import { SEAL_1_SOCKET_ID } from '../core/crystalSystem';
import { heightmapBinHeight } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { CrystalState, GameEvent, Pitch } from '../core/types';

const PITCH_HEX: Record<Pitch, string> = {
  quartz: '#EDEFF5',
  amber: '#F2A93B',
  cobalt: '#3E6BF2',
  verdigris: '#3FBF9A',
  violet: '#A46BF2'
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

/**
 * Retina 2D Canvas renderer for the cavern stone, polished walls, chutes, floor heightmap piles,
 * hexagonal Quartz crystals, Seal 1 ceiling geode, ×k interference glyphs, shards, Mites, and Great Bell.
 */
export class CavernRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly worldWidth: number;
  private readonly worldHeight: number;
  private readonly crystalFlashes = new Map<number, { intensity: number; k: number }>();
  private bursts: BurstEffect[] = [];
  private glyphs: FloatingGlyph[] = [];
  private highlight: SystemHighlight | null = null;
  private bellRecoil = 0;
  private bellTrueFlash = 0;
  private chuteFlash = 0;
  private sealStageFlash = 0;
  private reduceMotion = false;

  constructor(canvas: HTMLCanvasElement, worldWidth: number, worldHeight: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  highlightSystem(tag: string): void {
    this.highlight = { tag, remaining: 1.5, duration: 1.5 };
  }

  triggerBellRecoil(isTrueStrike: boolean): void {
    this.bellRecoil = isTrueStrike ? 1.0 : 0.7;
    if (isTrueStrike) this.bellTrueFlash = 1.0;
  }

  /** Returns a structure ID if the tap hit an in-world secondary fixture (burrow, striker, polishing rig). */
  hitTestStructure(worldX: number, worldY: number, sim: Simulation): string | null {
    const unlocked = sim.snapshot.unlockedDiscoveries;
    if (
      unlocked.includes('discovery.mite_burrow') &&
      Math.hypot(worldX - 88, worldY - 14) <= 24
    ) {
      return 'mite_burrow';
    }
    if (
      unlocked.includes('discovery.striker_arm') &&
      Math.hypot(worldX - 278, worldY - 34) <= 24
    ) {
      return 'striker_arm';
    }
    if (
      unlocked.includes('discovery.polishing_rig') &&
      Math.hypot(worldX - 16, worldY - 325) <= 24
    ) {
      return 'polishing_rig';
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
        if (event.k >= 2) {
          const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
          if (crystal) {
            this.spawnInterferenceGlyph(crystal, event.k);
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
      case 'sealStage': {
        this.sealStageFlash = 1.0;
        const seal = sim.snapshot.crystals.find((c) => c.socketID === SEAL_1_SOCKET_ID);
        if (seal) {
          this.bursts.push({
            x: seal.position.x,
            y: seal.position.y - 12,
            pitch: event.stage >= 5 ? 'amber' : seal.pitch,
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

  private spawnInterferenceGlyph(crystal: CrystalState, k: number): void {
    // Avoid stacking duplicate glyphs on the exact same crystal within 120 ms
    const recent = this.glyphs.find(
      (g) => Math.hypot(g.x - crystal.position.x, g.y - crystal.position.y) < 30 && g.age < 0.14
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

  render(sim: Simulation, dtFrame: number, interpDT: number, pixelW: number, pixelH: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, pixelW, pixelH);

    // Map world (0..390, 0..700) with y=0 at bottom to canvas pixels
    const scaleX = pixelW / this.worldWidth;
    const scaleY = pixelH / this.worldHeight;
    ctx.translate(0, pixelH);
    ctx.scale(scaleX, -scaleY);

    this.decayEffects(dtFrame);
    this.drawWallsAndChutes(sim);
    this.drawStructureFixtures(sim);
    this.drawSeal1(sim);
    this.drawFloorHeightmap(sim);
    this.drawCrystals(sim);
    this.drawShards(sim, interpDT);
    this.drawMites(sim);
    this.drawGreatBell(sim);
    this.drawSystemHighlight(sim);
    this.drawBursts();
    this.drawGlyphs();

    ctx.restore();
  }

  private decayEffects(dt: number): void {
    this.bellRecoil = Math.max(0, this.bellRecoil - dt * 5.2);
    this.bellTrueFlash = Math.max(0, this.bellTrueFlash - dt * 3.5);
    this.chuteFlash = Math.max(0, this.chuteFlash - dt * 4.0);
    this.sealStageFlash = Math.max(0, this.sealStageFlash - dt * 2.4);

    for (const [id, entry] of this.crystalFlashes) {
      const next = entry.intensity - dt * 5.2;
      if (next <= 0) this.crystalFlashes.delete(id);
      else this.crystalFlashes.set(id, { intensity: next, k: entry.k });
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

  private drawWallsAndChutes(sim: Simulation): void {
    const ctx = this.ctx;
    const w = sim.content.constants.world;
    const refl = sim.stats.value('wall.reflectivity');

    // Stone side walls
    ctx.fillStyle = '#1E2530';
    ctx.fillRect(0, 0, 8, this.worldHeight);
    ctx.fillRect(this.worldWidth - 8, 0, 8, this.worldHeight);

    // Ceiling stone flanks leaving the 120u central aperture
    const halfAp = w.apertureWidth * 0.5;
    ctx.fillRect(0, this.worldHeight - 16, w.bellX - halfAp, 16);
    ctx.fillRect(w.bellX + halfAp, this.worldHeight - 16, this.worldWidth - (w.bellX + halfAp), 16);

    // Inner stone rim — glows specularly as wall reflectivity rises (Echo)
    const rimAlpha = 0.08 + refl * 0.72;
    const rimWidth = 1.2 + refl * 2.2;
    ctx.save();
    if (refl > 0.01) {
      ctx.shadowColor = '#EDEFF5';
      ctx.shadowBlur = 4 + refl * 10;
    }
    ctx.fillStyle = `rgba(237, 239, 245, ${rimAlpha})`;
    ctx.fillRect(8, 0, rimWidth, this.worldHeight - 16);
    ctx.fillRect(this.worldWidth - 8 - rimWidth, 0, rimWidth, this.worldHeight - 16);
    ctx.restore();

    // Chute recesses at x < 24 and x > 366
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

  private drawStructureFixtures(sim: Simulation): void {
    const ctx = this.ctx;
    const unlocked = sim.snapshot.unlockedDiscoveries;

    // Mite Burrow arch near floor left of bell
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

    // Striker Arm pivot to the right of the Great Bell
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

    // Polishing Rig rail bracket on left wall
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
  }

  private drawSeal1(sim: Simulation): void {
    const seal = sim.snapshot.crystals.find((c) => c.socketID === SEAL_1_SOCKET_ID);
    if (!seal) return;

    const ctx = this.ctx;
    const stage = sim.snapshot.sealStages[1] ?? 0;
    const x = seal.position.x;
    const y = seal.position.y;

    ctx.save();
    ctx.translate(x, y);

    if (!seal.isAlive) {
      // Broken Seal 1: open luminous aperture with warm Amber glow from Chamber 2 above
      const grad = ctx.createRadialGradient(0, 26, 8, 0, 10, 90);
      grad.addColorStop(0, 'rgba(242, 169, 59, 0.65)');
      grad.addColorStop(0.55, 'rgba(242, 169, 59, 0.22)');
      grad.addColorStop(1, 'rgba(242, 169, 59, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 10, 90, 0, Math.PI * 2);
      ctx.fill();

      // Open aperture stone rim
      ctx.strokeStyle = 'rgba(242, 169, 59, 0.75)';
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

    // Subtle halo behind seal
    const halo = ctx.createRadialGradient(0, 0, 14, 0, 0, 74);
    halo.addColorStop(0, `rgba(237, 239, 245, ${0.12 + 0.25 * flash + 0.3 * this.sealStageFlash})`);
    halo.addColorStop(1, 'rgba(237, 239, 245, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();

    // Faceted geode dome protruding from ceiling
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

    ctx.shadowColor = '#EDEFF5';
    ctx.shadowBlur = 10 + 12 * flash;
    ctx.fillStyle = `rgba(180, 192, 214, ${0.34 + 0.2 * flash})`;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = `rgba(237, 239, 245, ${0.72 + 0.28 * flash})`;
    ctx.stroke();

    // Inner crystal facets
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(-26, -34);
    ctx.lineTo(-14, 16);
    ctx.lineTo(0, -44);
    ctx.lineTo(14, 16);
    ctx.lineTo(26, -34);
    ctx.strokeStyle = 'rgba(237, 239, 245, 0.26)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Progressive crack stages (1..4 visible before breaking at 5)
    if (stage >= 1 || damage > 0.08) {
      ctx.strokeStyle = stage >= 3 ? '#F2A93B' : '#0E1116';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      // Stage 1 crack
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

    // 5 subtle stage pips directly beneath the geode
    const pipSpacing = 12;
    const startX = -pipSpacing * 2;
    for (let i = 0; i < 5; i++) {
      const cracked = i < stage;
      ctx.beginPath();
      ctx.arc(startX + i * pipSpacing, -54, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = cracked ? '#F2A93B' : 'rgba(237, 239, 245, 0.26)';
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
    const radius =
      sim.content.crystals.archetypes.find((a) => a.kind === 'plain')?.radius ?? 18;
    const regrowTime = sim.content.constants.crystals.socketRegrowTime;

    for (const c of sim.snapshot.crystals) {
      if (c.kind === 'seal' || c.kind === 'lid') continue;
      const color = PITCH_HEX[c.pitch];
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

        this.traceHexagon(radius);
        ctx.fillStyle = `rgba(237, 239, 245, ${0.84 - 0.3 * damage + 0.16 * flash})`;
        ctx.fill();
        ctx.lineWidth = 1.6 + 0.5 * kBoost * flash;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        // Visible crack lines as crystal takes strain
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
        this.traceHexagon(radius);
        ctx.strokeStyle = `rgba(237, 239, 245, ${0.22 + 0.4 * prog})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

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

      ctx.save();
      ctx.translate(m.x, 4.5 + bob);
      if (isStunned) {
        ctx.rotate(Math.sin(m.stunRemaining * 42) * 0.45);
        ctx.globalAlpha = 0.65;
      }

      // Antennae
      ctx.beginPath();
      ctx.moveTo(-2, 3.2);
      ctx.lineTo(-4.2, 7.2);
      ctx.moveTo(2, 3.2);
      ctx.lineTo(4.2, 7.2);
      ctx.strokeStyle = '#BAC4D6';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Round body (8 pt diameter)
      ctx.beginPath();
      ctx.arc(0, 0, 4.0, 0, Math.PI * 2);
      ctx.fillStyle = '#BAC4D6';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Held shard
      if (m.carriedPitch && m.carriedAmount > 0) {
        ctx.beginPath();
        ctx.arc(0, 6.8, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = PITCH_HEX[m.carriedPitch];
        ctx.fill();
      }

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

    ctx.save();
    ctx.translate(bellX, bellY);

    // Striker contracting beat ring
    if (strikerUnlocked) {
      const ringRadius = 56 - 20 * beatProgress;
      ctx.beginPath();
      ctx.arc(0, 2, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(242, 218, 168, ${0.22 + 0.68 * beatProgress})`;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // Luminous halo behind bell
    const haloAlpha = 0.12 + 0.24 * this.bellRecoil + 0.35 * this.bellTrueFlash;
    const grad = ctx.createRadialGradient(0, 2, 6, 0, 2, 46);
    grad.addColorStop(0, `rgba(242, 218, 168, ${haloAlpha})`);
    grad.addColorStop(1, 'rgba(242, 218, 168, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 2, 46, 0, Math.PI * 2);
    ctx.fill();

    // Bell body with recoil scale and pile-dampening alpha
    const scale = 1 + 0.14 * this.bellRecoil;
    ctx.scale(scale, scale);
    ctx.globalAlpha = 0.55 + 0.45 * dampening;

    ctx.beginPath();
    ctx.moveTo(-25, -18);
    ctx.quadraticCurveTo(-22, -1, -16, 12);
    ctx.quadraticCurveTo(-11, 25, 0, 25);
    ctx.quadraticCurveTo(11, 25, 16, 12);
    ctx.quadraticCurveTo(22, -1, 25, -18);
    ctx.closePath();

    ctx.fillStyle = '#D6B070';
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = '#F2DAA8';
    ctx.stroke();

    // Clapper dot
    ctx.beginPath();
    ctx.arc(0, -18, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F2DAA8';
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

    ctx.save();
    ctx.strokeStyle = `rgba(242, 169, 59, ${alpha})`;
    ctx.fillStyle = `rgba(242, 169, 59, ${alpha * 0.22})`;
    ctx.lineWidth = 2.2;

    if (tag === 'piles' || tag === 'shards' || tag === 'chutes') {
      ctx.fillRect(0, 0, this.worldWidth, 34);
      ctx.strokeRect(2, 2, this.worldWidth - 4, 30);
    } else if (tag === 'great_bell' || tag === 'damage' || tag === 'reach' || tag === 'active_play' || tag === 'idle' || tag === 'hum') {
      ctx.beginPath();
      ctx.arc(sim.content.constants.world.bellX, 32, 62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (tag === 'mite_stun') {
      for (const m of sim.snapshot.mites) {
        ctx.beginPath();
        ctx.arc(m.x, 8, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (sim.snapshot.mites.length === 0) {
        ctx.beginPath();
        ctx.arc(88, 12, 22, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (tag === 'interference' || tag === 'chains') {
      // Highlight reflective walls and crystals
      ctx.fillRect(6, 0, 12, this.worldHeight - 16);
      ctx.fillRect(this.worldWidth - 18, 0, 12, this.worldHeight - 16);
      for (const c of sim.snapshot.crystals) {
        if (!c.isAlive || c.kind === 'seal') continue;
        ctx.beginPath();
        ctx.arc(c.position.x, c.position.y, 24, 0, Math.PI * 2);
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
      ctx.strokeStyle = b.pitch === 'amber'
        ? `rgba(242, 169, 59, ${(1 - t) * 0.92})`
        : `rgba(255, 255, 255, ${(1 - t) * 0.9})`;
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
      // Un-flip Y so text renders upright in world coordinates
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

  private traceHexagon(radius: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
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
