import type { Pitch } from '../core/types';
import { PITCH_ORDER } from '../core/types';

export const PITCH_HEX: Record<Pitch, string> = {
  quartz: '#EDEFF5',
  amber: '#F2A93B',
  cobalt: '#3E6BF2',
  verdigris: '#3FBF9A',
  violet: '#A46BF2',
  sky: '#9EE4FF'
};

export const PITCH_LIGHT_HEX: Record<Pitch, string> = {
  quartz: '#FFFFFF',
  amber: '#FFD994',
  cobalt: '#90B4FF',
  verdigris: '#9EF2D6',
  violet: '#D6B8FF',
  sky: '#E0F7FF'
};

export const PITCH_DARK_HEX: Record<Pitch, string> = {
  quartz: '#6B778F',
  amber: '#8B4D0E',
  cobalt: '#162F7A',
  verdigris: '#155444',
  violet: '#47217F',
  sky: '#2A7DA8'
};

export const PITCH_RGB_STR: Record<Pitch, string> = {
  quartz: '237, 239, 245',
  amber: '242, 169, 59',
  cobalt: '62, 107, 242',
  verdigris: '63, 191, 154',
  violet: '164, 107, 242',
  sky: '158, 228, 255'
};

export const CHAMBER_THEMES: Record<
  number,
  {
    tint: string;
    veinRGB: string;
    archRGB: string;
    stoneTint: string;
    motePitch: Pitch;
  }
> = {
  1: {
    tint: 'rgba(14, 18, 26, 0.25)',
    veinRGB: '200, 212, 232',
    archRGB: '36, 44, 58',
    stoneTint: '#1C2330',
    motePitch: 'quartz'
  },
  2: {
    tint: 'rgba(54, 34, 14, 0.22)',
    veinRGB: '242, 169, 59',
    archRGB: '54, 42, 30',
    stoneTint: '#242228',
    motePitch: 'amber'
  },
  3: {
    tint: 'rgba(16, 28, 62, 0.26)',
    veinRGB: '62, 107, 242',
    archRGB: '28, 42, 74',
    stoneTint: '#192238',
    motePitch: 'cobalt'
  },
  4: {
    tint: 'rgba(14, 46, 42, 0.24)',
    veinRGB: '63, 191, 154',
    archRGB: '24, 54, 50',
    stoneTint: '#182A2B',
    motePitch: 'verdigris'
  },
  5: {
    tint: 'rgba(38, 20, 62, 0.26)',
    veinRGB: '164, 107, 242',
    archRGB: '46, 30, 68',
    stoneTint: '#231C34',
    motePitch: 'violet'
  },
  6: {
    tint: 'rgba(24, 44, 66, 0.24)',
    veinRGB: '158, 228, 255',
    archRGB: '40, 56, 78',
    stoneTint: '#1E2A3C',
    motePitch: 'sky'
  }
};

export function hash2(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function tileableNoise(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const gx = u * periodX;
  const gy = v * periodY;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % periodX) + periodX) % periodX;
  const ix1 = (ix0 + 1) % periodX;
  const iy0 = ((y0 % periodY) + periodY) % periodY;
  const iy1 = (iy0 + 1) % periodY;

  const n00 = hash2(ix0, iy0, seed);
  const n10 = hash2(ix1, iy0, seed);
  const n01 = hash2(ix0, iy1, seed);
  const n11 = hash2(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

export function tileableFbm(u: number, v: number, baseX: number, baseY: number, seed: number): number {
  let sum = 0;
  let amp = 0.52;
  let norm = 0;
  for (let oct = 0; oct < 4; oct++) {
    const mult = 1 << oct;
    sum += tileableNoise(u, v, baseX * mult, baseY * mult, seed + oct * 97) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function createOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Could not acquire offscreen 2D context');
  return [c, ctx];
}

/**
 * Startup-baked procedural texture atlas cached once in memory (~2 MB).
 * Provides seamless stone strata, chiseled masonry, hammered bronze, velvet moss,
 * and pre-rendered radial glow stamps for zero-allocation 60/120 fps rendering.
 */
export class ProceduralTextures {
  readonly basaltCanvas: HTMLCanvasElement;
  readonly masonryCanvas: HTMLCanvasElement;
  readonly bronzeCanvas: HTMLCanvasElement;
  readonly mossCanvas: HTMLCanvasElement;

  readonly basaltPattern: CanvasPattern | null;
  readonly masonryPattern: CanvasPattern | null;
  readonly bronzePattern: CanvasPattern | null;
  readonly mossPattern: CanvasPattern | null;

  readonly glowStamps: Record<Pitch, HTMLCanvasElement>;
  readonly warmGlowStamp: HTMLCanvasElement;

  constructor(targetCtx: CanvasRenderingContext2D) {
    this.basaltCanvas = this.bakeBasalt(160, 160);
    this.masonryCanvas = this.bakeMasonry(64, 96);
    this.bronzeCanvas = this.bakeBronze(64, 64);
    this.mossCanvas = this.bakeMoss(48, 48);

    this.basaltPattern = targetCtx.createPattern(this.basaltCanvas, 'repeat');
    this.masonryPattern = targetCtx.createPattern(this.masonryCanvas, 'repeat');
    this.bronzePattern = targetCtx.createPattern(this.bronzeCanvas, 'repeat');
    this.mossPattern = targetCtx.createPattern(this.mossCanvas, 'repeat');

    const stamps = {} as Record<Pitch, HTMLCanvasElement>;
    for (const p of PITCH_ORDER) {
      stamps[p] = this.bakeGlowStamp(PITCH_RGB_STR[p], 64);
    }
    this.glowStamps = stamps;
    this.warmGlowStamp = this.bakeGlowStamp('255, 224, 158', 64);
  }

  private bakeBasalt(w: number, h: number): HTMLCanvasElement {
    const [canvas, ctx] = createOffscreen(w, h);
    const img = ctx.createImageData(w, h);
    const data = img.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        // Layered subterranean strata: elongated horizontal cleavage + fine mineral grain
        const strata = tileableFbm(u, v, 3, 9, 101);
        const detail = tileableFbm(u, v, 10, 10, 307);
        const pit = hash2(x, y, 709);

        // Subtle horizontal ridge lighting
        const strataNext = tileableFbm(u, (v + 1 / h) % 1, 3, 9, 101);
        const ridge = (strata - strataNext) * 7.5;

        const base = 11 + strata * 13 + detail * 7 + ridge * 9 + (pit - 0.5) * 3.5;
        const r = Math.max(6, Math.min(44, Math.round(base * 0.86)));
        const g = Math.max(8, Math.min(52, Math.round(base * 1.02)));
        const b = Math.max(12, Math.min(68, Math.round(base * 1.32)));

        const idx = (y * w + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Delicate mineral flecks & hairline rock fissures
    ctx.strokeStyle = 'rgba(6, 8, 12, 0.36)';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 12; i++) {
      const sx = hash2(i, 1, 911) * w;
      const sy = hash2(i, 2, 911) * h;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (hash2(i, 3, 911) - 0.5) * 36, sy + (hash2(i, 4, 911) - 0.5) * 14);
      ctx.stroke();
    }

    for (let i = 0; i < 38; i++) {
      const fx = hash2(i, 7, 1213) * w;
      const fy = hash2(i, 8, 1213) * h;
      const a = 0.04 + hash2(i, 9, 1213) * 0.09;
      ctx.fillStyle = `rgba(210, 224, 248, ${a.toFixed(3)})`;
      ctx.fillRect(fx, fy, 1.3, 1.3);
    }

    return canvas;
  }

  private bakeMasonry(w: number, h: number): HTMLCanvasElement {
    const [canvas, ctx] = createOffscreen(w, h);
    ctx.fillStyle = '#18202C';
    ctx.fillRect(0, 0, w, h);

    const rows = 4;
    const rowH = h / rows;

    for (let row = 0; row < rows; row++) {
      const y = row * rowH;
      const cols = 2;
      const colW = w / cols;
      const offset = (row % 2) * (colW * 0.5);

      for (let col = -1; col <= cols; col++) {
        const x = col * colW + offset;
        const tone = hash2(col + 10, row, 409);
        const shade = Math.round(25 + tone * 14);
        ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 1.18)}, ${Math.round(shade * 1.48)})`;
        ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2);

        // Top-left stone bevel highlight
        ctx.fillStyle = 'rgba(205, 220, 245, 0.14)';
        ctx.fillRect(x + 1, y + 1, colW - 2, 1.5);
        ctx.fillRect(x + 1, y + 1, 1.5, rowH - 2);

        // Bottom-right chisel shadow
        ctx.fillStyle = 'rgba(4, 6, 10, 0.45)';
        ctx.fillRect(x + 1, y + rowH - 2.5, colW - 2, 1.5);
        ctx.fillRect(x + colW - 2.5, y + 1, 1.5, rowH - 2);
      }

      // Mortar seam
      ctx.fillStyle = 'rgba(5, 7, 11, 0.72)';
      ctx.fillRect(0, y, w, 1.4);
    }

    // Subtle stone grain speckle
    for (let i = 0; i < 120; i++) {
      const px = hash2(i, 1, 557) * w;
      const py = hash2(i, 2, 557) * h;
      const bright = hash2(i, 3, 557) > 0.5;
      ctx.fillStyle = bright ? 'rgba(220, 232, 252, 0.08)' : 'rgba(5, 7, 12, 0.16)';
      ctx.fillRect(px, py, 1.5, 1.5);
    }

    return canvas;
  }

  private bakeBronze(w: number, h: number): HTMLCanvasElement {
    const [canvas, ctx] = createOffscreen(w, h);
    const img = ctx.createImageData(w, h);
    const data = img.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const hammer = tileableFbm(u, v, 6, 6, 821);
        const sheen = 0.85 + hammer * 0.32;
        const r = Math.min(255, Math.round(198 * sheen));
        const g = Math.min(255, Math.round(158 * sheen));
        const b = Math.min(255, Math.round(92 * sheen));
        const idx = (y * w + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Fine brushed patina streaks
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.12)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 18; i++) {
      const y = hash2(i, 5, 823) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + (hash2(i, 6, 823) - 0.5) * 2);
      ctx.stroke();
    }

    return canvas;
  }

  private bakeMoss(w: number, h: number): HTMLCanvasElement {
    const [canvas, ctx] = createOffscreen(w, h);
    ctx.fillStyle = '#183A2E';
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 72; i++) {
      const x = hash2(i, 1, 613) * w;
      const y = hash2(i, 2, 613) * h;
      const r = 1.4 + hash2(i, 3, 613) * 3.0;
      const hue = hash2(i, 4, 613);
      ctx.fillStyle =
        hue > 0.72
          ? 'rgba(116, 224, 178, 0.36)'
          : hue > 0.35
            ? 'rgba(54, 152, 118, 0.45)'
            : 'rgba(18, 56, 44, 0.55)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return canvas;
  }

  private bakeGlowStamp(rgbStr: string, size: number): HTMLCanvasElement {
    const [canvas, ctx] = createOffscreen(size, size);
    const c = size * 0.5;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, `rgba(${rgbStr}, 1.0)`);
    grad.addColorStop(0.28, `rgba(${rgbStr}, 0.52)`);
    grad.addColorStop(0.65, `rgba(${rgbStr}, 0.14)`);
    grad.addColorStop(1, `rgba(${rgbStr}, 0.0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  }
}
