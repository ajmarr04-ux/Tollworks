import type { Pitch } from '../core/types';
import { PITCH_HEX, PITCH_LIGHT_HEX, PITCH_RGB_STR } from './ProceduralTextures';

type ParticleKind = 'splinter' | 'spark' | 'glint';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  age: number;
  duration: number;
  pitch: Pitch;
  gravity: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  pitch: Pitch;
  age: number;
  duration: number;
  maxRadius: number;
  doubleRing: boolean;
}

const MAX_PARTICLES = 256;

/**
 * Zero-GC pooled particle & shockwave VFX engine for crystal shatters,
 * bell strike sparks, mirror reflections, and floor-chute banking glints.
 */
export class ParticleSystem {
  private readonly pool: Particle[];
  private cursor = 0;
  private rings: ShockwaveRing[] = [];
  private rngState = 0x9e3779b9;

  constructor() {
    this.pool = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: 'spark',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      vrot: 0,
      size: 3,
      age: 0,
      duration: 0.5,
      pitch: 'quartz',
      gravity: 0
    }));
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967295;
  }

  private spawn(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    duration: number,
    pitch: Pitch,
    gravity: number
  ): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.rot = this.rand() * Math.PI * 2;
    p.vrot = (this.rand() - 0.5) * 14;
    p.size = size;
    p.age = 0;
    p.duration = duration;
    p.pitch = pitch;
    p.gravity = gravity;
  }

  spawnRing(
    x: number,
    y: number,
    pitch: Pitch,
    duration: number,
    maxRadius: number,
    doubleRing = false
  ): void {
    if (this.rings.length >= 48) {
      this.rings.shift();
    }
    this.rings.push({ x, y, pitch, age: 0, duration, maxRadius, doubleRing });
  }

  spawnCrystalShatter(x: number, y: number, pitch: Pitch, k: number, reduceMotion: boolean): void {
    this.spawnRing(x, y, pitch, 0.28 + 0.04 * Math.min(k - 1, 3), 34 + 8 * Math.min(k - 1, 4), k >= 3);
    if (reduceMotion) return;

    if (k >= 4) {
      this.spawnRing(x, y, pitch, 0.52, 118, true);
    }

    const count = Math.min(8 + k * 3, 22);
    for (let i = 0; i < count; i++) {
      const ang = this.rand() * Math.PI * 2;
      const spd = 45 + this.rand() * (95 + k * 20);
      this.spawn(
        i % 3 === 0 ? 'spark' : 'splinter',
        x + (this.rand() - 0.5) * 10,
        y + (this.rand() - 0.5) * 10,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd + 35,
        2.4 + this.rand() * 3.4,
        0.38 + this.rand() * 0.36,
        pitch,
        -260
      );
    }
  }

  spawnBellSparks(x: number, y: number, pitch: Pitch, isTrueStrike: boolean, reduceMotion: boolean): void {
    if (reduceMotion) return;
    const count = isTrueStrike ? 14 : 6;
    for (let i = 0; i < count; i++) {
      const ang = Math.PI * 0.1 + this.rand() * Math.PI * 0.8;
      const spd = (isTrueStrike ? 70 : 40) + this.rand() * 85;
      this.spawn(
        'spark',
        x + (this.rand() - 0.5) * 26,
        y + (this.rand() - 0.5) * 12,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        2.0 + this.rand() * 2.2,
        0.32 + this.rand() * 0.28,
        isTrueStrike ? 'amber' : pitch,
        -60
      );
    }
  }

  spawnChuteGlints(leftX: number, rightX: number, reduceMotion: boolean): void {
    if (reduceMotion) return;
    for (let i = 0; i < 4; i++) {
      const baseX = i % 2 === 0 ? leftX * 0.5 : rightX;
      this.spawn(
        'glint',
        baseX + (this.rand() - 0.5) * 14,
        6,
        (this.rand() - 0.5) * 16,
        32 + this.rand() * 44,
        2.0 + this.rand() * 1.8,
        0.38 + this.rand() * 0.24,
        'quartz',
        0
      );
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.duration) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      p.vx *= 1 - Math.min(dt * 1.8, 0.5);
      if (p.y < 1) {
        p.y = 1;
        p.vy = Math.abs(p.vy) * 0.35;
        p.vx *= 0.65;
      }
    }

    this.rings = this.rings.filter((r) => {
      r.age += dt;
      return r.age < r.duration;
    });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // 1. Shockwave rings
    for (const r of this.rings) {
      const t = r.age / r.duration;
      const rad = 10 + t * r.maxRadius;
      const alpha = (1 - t) * 0.9;
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${PITCH_RGB_STR[r.pitch]}, ${alpha})`;
      ctx.lineWidth = 2.4 * (1 - t * 0.55);
      ctx.stroke();

      if (r.doubleRing && rad > 18) {
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.55})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Pooled splinters, sparks & glints
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      const t = p.age / p.duration;
      const alpha = Math.max(0, 1 - t * t);
      const sz = p.size * (1 - t * 0.45);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalAlpha = alpha;

      if (p.kind === 'splinter') {
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(0, sz * 1.15);
        ctx.lineTo(sz * 0.55, 0);
        ctx.lineTo(0, -sz * 1.15);
        ctx.lineTo(-sz * 0.55, 0);
        ctx.closePath();
        ctx.fillStyle = PITCH_HEX[p.pitch];
        ctx.fill();
        ctx.strokeStyle = PITCH_LIGHT_HEX[p.pitch];
        ctx.lineWidth = 0.6;
        ctx.stroke();
      } else if (p.kind === 'glint') {
        ctx.fillStyle = '#FFF7DF';
        ctx.beginPath();
        ctx.moveTo(0, sz * 1.3);
        ctx.lineTo(sz * 0.35, 0);
        ctx.lineTo(0, -sz * 1.3);
        ctx.lineTo(-sz * 0.35, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = PITCH_LIGHT_HEX[p.pitch];
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }
}
