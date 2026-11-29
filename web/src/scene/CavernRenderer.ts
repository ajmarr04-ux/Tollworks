import { heightmapBinHeight } from '../core/shardSystem';
import type { Simulation } from '../core/simulation';
import type { GameEvent, Pitch } from '../core/types';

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
}

/**
 * Retina 2D Canvas renderer for the cavern stone, chutes, floor heightmap piles,
 * hexagonal Quartz crystals, airborne shards, Carrier Mites, and the Great Bell.
 */
export class CavernRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly worldWidth: number;
  private readonly worldHeight: number;
  private readonly crystalFlashes = new Map<number, number>();
  private bursts: BurstEffect[] = [];
  private bellRecoil = 0;
  private bellTrueFlash = 0;
  private chuteFlash = 0;

  constructor(canvas: HTMLCanvasElement, worldWidth: number, worldHeight: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
  }

  triggerBellRecoil(isTrueStrike: boolean): void {
    this.bellRecoil = isTrueStrike ? 1.0 : 0.7;
    if (isTrueStrike) this.bellTrueFlash = 1.0;
  }

  handleEvent(event: GameEvent, sim: Simulation): void {
    switch (event.type) {
      case 'crystalHit':
        this.crystalFlashes.set(event.crystalID, 1.0);
        break;
      case 'crystalFractured': {
        const crystal = sim.snapshot.crystals.find((c) => c.socketID === event.crystalID);
        if (crystal) {
          this.bursts.push({
            x: crystal.position.x,
            y: crystal.position.y,
            pitch: event.pitch,
            age: 0,
            duration: 0.28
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
    this.drawFloorHeightmap(sim);
    this.drawCrystals(sim);
    this.drawShards(sim, interpDT);
    this.drawMites(sim);
    this.drawGreatBell(sim);
    this.drawBursts();

    ctx.restore();
  }

  private decayEffects(dt: number): void {
    this.bellRecoil = Math.max(0, this.bellRecoil - dt * 5.2);
    this.bellTrueFlash = Math.max(0, this.bellTrueFlash - dt * 3.5);
    this.chuteFlash = Math.max(0, this.chuteFlash - dt * 4.0);

    for (const [id, val] of this.crystalFlashes) {
      const next = val - dt * 6.0;
      if (next <= 0) this.crystalFlashes.delete(id);
      else this.crystalFlashes.set(id, next);
    }

    this.bursts = this.bursts.filter((b) => {
      b.age += dt;
      return b.age < b.duration;
    });
  }

  private drawWallsAndChutes(sim: Simulation): void {
    const ctx = this.ctx;
    const w = sim.content.constants.world;

    // Stone side walls
    ctx.fillStyle = '#1E2530';
    ctx.fillRect(0, 0, 8, this.worldHeight);
    ctx.fillRect(this.worldWidth - 8, 0, 8, this.worldHeight);

    // Subtle inner stone rim
    ctx.fillStyle = 'rgba(237, 239, 245, 0.06)';
    ctx.fillRect(8, 0, 1.2, this.worldHeight);
    ctx.fillRect(this.worldWidth - 9.2, 0, 1.2, this.worldHeight);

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
      const color = PITCH_HEX[c.pitch];
      ctx.save();
      ctx.translate(c.position.x, c.position.y);

      if (c.isAlive) {
        const damage = c.maxHP > 0 ? Math.min(Math.max(1 - c.hp / c.maxHP, 0), 1) : 0;
        const flash = this.crystalFlashes.get(c.socketID) ?? 0;
        const scale = 1 - 0.1 * damage + 0.14 * flash;
        ctx.scale(scale, scale);

        ctx.shadowColor = color;
        ctx.shadowBlur = 8 + 10 * flash;

        this.traceHexagon(radius);
        ctx.fillStyle = `rgba(237, 239, 245, ${0.84 - 0.3 * damage + 0.15 * flash})`;
        ctx.fill();
        ctx.lineWidth = 1.6;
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

  private drawBursts(): void {
    const ctx = this.ctx;
    for (const b of this.bursts) {
      const t = b.age / b.duration;
      const r = 10 + t * 28;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - t) * 0.9})`;
      ctx.lineWidth = 2.2 * (1 - t * 0.5);
      ctx.stroke();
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
