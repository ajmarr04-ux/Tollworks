import { Simulation } from '../core/simulation';
import { MAX_IMPLEMENTED_CHAMBER } from '../core/crystalSystem';
import type { Pitch, PrismWallsState, Wave } from '../core/types';
import { PITCH_ORDER, waveAmplitude, waveRadius } from '../core/types';
import { expandWaveImages } from '../core/waveSystem';
import type { CameraViewport } from './CameraController';

export const MAX_RENDERED_WAVES = 64;

const PITCH_RGB: Record<Pitch, [number, number, number]> = {
  quartz: [0xed / 255, 0xef / 255, 0xf5 / 255],
  amber: [0xf2 / 255, 0xa9 / 255, 0x3b / 255],
  cobalt: [0x3e / 255, 0x6b / 255, 0xf2 / 255],
  verdigris: [0x3f / 255, 0xbf / 255, 0x9a / 255],
  violet: [0xa4 / 255, 0x6b / 255, 0xf2 / 255],
  sky: [0x9e / 255, 0xe4 / 255, 0xff / 255]
};

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform vec2 u_viewOrigin;
uniform vec2 u_viewSize;
uniform vec2 u_worldBounds;
uniform int u_waveCount;
uniform float u_highContrast;
uniform float u_time;
uniform vec4 u_wavePosRad[${MAX_RENDERED_WAVES}];
uniform vec4 u_waveColorAlpha[${MAX_RENDERED_WAVES}];

void main() {
  vec2 worldPos = u_viewOrigin + v_uv * u_viewSize;
  if (worldPos.x < 0.0 || worldPos.x > u_worldBounds.x || worldPos.y < 0.0 || worldPos.y > u_worldBounds.y) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 accum = vec3(0.0);
  float maxAlpha = 0.0;
  float coreSum = 0.0;
  float coreMax = 0.0;
  float widthBoost = mix(1.0, 1.45, u_highContrast);
  float glowWeight = mix(0.42, 0.24, u_highContrast);

  // Wall proximity for subtle stone specular catchlight when waves sweep along walls
  float wallDist = min(abs(worldPos.x - 8.0), abs(worldPos.x - (u_worldBounds.x - 8.0)));
  float wallBand = 1.0 - smoothstep(0.0, 9.0, wallDist);

  for (int i = 0; i < ${MAX_RENDERED_WAVES}; i++) {
    if (i >= u_waveCount) break;
    vec4 pr = u_wavePosRad[i];
    vec4 ca = u_waveColorAlpha[i];

    vec2 diff = worldPos - pr.xy;
    float dist = length(diff);
    float signedDelta = dist - pr.z;
    float delta = abs(signedDelta);
    float ringW = pr.w * widthBoost;

    // Subtle angular harmonic shimmer along the acoustic crest
    float angle = atan(diff.y, diff.x);
    float shimmer = 0.92 + 0.08 * sin(angle * 10.0 + u_time * 3.0 + pr.z * 0.05);

    // Primary luminous wave crest
    float core = (1.0 - smoothstep(ringW * 0.32, ringW * 0.95, delta)) * shimmer;
    // Soft wide atmospheric halo
    float glow = (1.0 - smoothstep(ringW * 0.6, ringW * 3.4, delta)) * glowWeight;
    // Delicate trailing harmonic overtone just inside the expanding front
    float echoDelta = abs(signedDelta + ringW * 2.4);
    float echo = (1.0 - smoothstep(ringW * 0.25, ringW * 0.85, echoDelta)) * 0.26 * step(ringW * 3.0, pr.z);

    float intensity = clamp(core + glow + echo, 0.0, 1.0) * ca.a;
    // Slight wall catchlight boost where the wave meets the polished stone edge
    intensity += core * wallBand * 0.24 * ca.a;

    accum += ca.rgb * intensity;
    maxAlpha = max(maxAlpha, intensity);

    float coreEnergy = core * ca.a;
    coreSum += coreEnergy;
    coreMax = max(coreMax, coreEnergy);
  }

  // Constructive interference hotspot bloom where 2+ wave crests cross
  float overlap = max(0.0, coreSum - coreMax);
  float hotspot = smoothstep(0.08, 0.65, overlap) * 0.55;
  accum += vec3(1.0, 0.97, 0.9) * hotspot;
  maxAlpha = clamp(maxAlpha + hotspot * 0.75, 0.0, 1.0);

  gl_FragColor = vec4(accum, maxAlpha);
}
`;

interface RingScratch {
  x: number;
  y: number;
  radius: number;
  widthPx: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  effAmp: number;
}

const MAX_SCRATCH_RINGS = 384; // 96 waves * up to 4 images (0 + 1st/2nd order)

/**
 * Full-screen WebGL fragment shader rendering up to 64 active luminous wave rings
 * across the camera viewport of the multi-chamber cavern.
 */
export class WaveWebGLRenderer {
  private readonly gl: WebGLRenderingContext | null;
  private readonly program: WebGLProgram | null = null;
  private readonly uViewOrigin: WebGLUniformLocation | null = null;
  private readonly uViewSize: WebGLUniformLocation | null = null;
  private readonly uWorldBounds: WebGLUniformLocation | null = null;
  private readonly uWaveCount: WebGLUniformLocation | null = null;
  private readonly uHighContrast: WebGLUniformLocation | null = null;
  private readonly uTime: WebGLUniformLocation | null = null;
  private readonly uWavePosRad: WebGLUniformLocation | null = null;
  private readonly uWaveColorAlpha: WebGLUniformLocation | null = null;
  private readonly posRadData = new Float32Array(MAX_RENDERED_WAVES * 4);
  private readonly colorAlphaData = new Float32Array(MAX_RENDERED_WAVES * 4);
  private readonly ringScratch: RingScratch[];
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private highContrast = false;

  constructor(canvas: HTMLCanvasElement, worldWidth: number, chamberHeight: number) {
    this.worldWidth = worldWidth;
    this.chamberHeight = chamberHeight;
    this.ringScratch = Array.from({ length: MAX_SCRATCH_RINGS }, () => ({
      x: 0,
      y: 0,
      radius: 0,
      widthPx: 0,
      r: 0,
      g: 0,
      b: 0,
      alpha: 0,
      effAmp: 0
    }));

    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
    this.gl = gl;
    if (!gl) return;

    const vs = this.compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

    this.program = program;
    this.uViewOrigin = gl.getUniformLocation(program, 'u_viewOrigin');
    this.uViewSize = gl.getUniformLocation(program, 'u_viewSize');
    this.uWorldBounds = gl.getUniformLocation(program, 'u_worldBounds');
    this.uWaveCount = gl.getUniformLocation(program, 'u_waveCount');
    this.uHighContrast = gl.getUniformLocation(program, 'u_highContrast');
    this.uTime = gl.getUniformLocation(program, 'u_time');
    this.uWavePosRad = gl.getUniformLocation(program, 'u_wavePosRad');
    this.uWaveColorAlpha = gl.getUniformLocation(program, 'u_waveColorAlpha');

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  }

  get isReady(): boolean {
    return this.gl !== null && this.program !== null;
  }

  setHighContrast(value: boolean): void {
    this.highContrast = value;
  }

  resize(pixelWidth: number, pixelHeight: number): void {
    if (!this.gl) return;
    this.gl.viewport(0, 0, pixelWidth, pixelHeight);
  }

  render(
    waves: readonly Wave[],
    reflectivity: number,
    prismWalls: PrismWallsState,
    unlockedChambers: number,
    viewport: CameraViewport,
    currentTick: number,
    interpFraction: number
  ): void {
    const gl = this.gl;
    if (!gl || !this.program) return;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (waves.length === 0) return;

    const effTick = currentTick + interpFraction;
    const maxPitchIdx = Math.max(0, Math.min(unlockedChambers - 1, PITCH_ORDER.length - 1));
    const imageAlphaScale = this.highContrast ? 0.85 : 0.6;
    const maxAlphaCap = this.highContrast ? 1.0 : 0.85;
    let ringCount = 0;

    for (let wi = 0; wi < waves.length; wi++) {
      const w = waves[wi];
      const age = Math.max(0, (effTick - w.birthTick) * Simulation.fixedDeltaTime);
      const radius = waveRadius(w, age);
      const baseAmp = waveAmplitude(w, age);
      const images = expandWaveImages(w, this.worldWidth, reflectivity, prismWalls, maxPitchIdx);

      for (let ii = 0; ii < images.length; ii++) {
        if (ringCount >= MAX_SCRATCH_RINGS) break;
        const img = images[ii];
        const effAmp = baseAmp * img.ampMultiplier;
        if (effAmp < 0.25) continue;
        const widthPx = Math.min(Math.max(1.5 + 1.2 * Math.log10(Math.max(effAmp, 1)), 1.5), 5.0);
        const baseAlpha =
          w.a0 > 0
            ? Math.min(Math.max((effAmp / w.a0) * (this.highContrast ? 0.95 : 0.8), 0), maxAlphaCap)
            : 0;
        const alpha = img.imageIndex === 0 ? baseAlpha : baseAlpha * imageAlphaScale;
        if (alpha <= 0.01) continue;

        const rgb = PITCH_RGB[img.pitch];
        const slot = this.ringScratch[ringCount++];
        slot.x = img.origin.x;
        slot.y = img.origin.y;
        slot.radius = radius;
        slot.widthPx = widthPx;
        slot.r = rgb[0];
        slot.g = rgb[1];
        slot.b = rgb[2];
        slot.alpha = alpha;
        slot.effAmp = effAmp;
      }
    }

    if (ringCount === 0) return;

    // Select top MAX_RENDERED_WAVES by effective amplitude without allocating
    const count = Math.min(ringCount, MAX_RENDERED_WAVES);
    if (ringCount > MAX_RENDERED_WAVES) {
      // Partial selection sort for top 64 loudest rings
      for (let i = 0; i < count; i++) {
        let bestIdx = i;
        let bestAmp = this.ringScratch[i].effAmp;
        for (let j = i + 1; j < ringCount; j++) {
          if (this.ringScratch[j].effAmp > bestAmp) {
            bestAmp = this.ringScratch[j].effAmp;
            bestIdx = j;
          }
        }
        if (bestIdx !== i) {
          const tmp = this.ringScratch[i];
          this.ringScratch[i] = this.ringScratch[bestIdx];
          this.ringScratch[bestIdx] = tmp;
        }
      }
    }

    for (let i = 0; i < count; i++) {
      const r = this.ringScratch[i];
      const off = i * 4;
      this.posRadData[off] = r.x;
      this.posRadData[off + 1] = r.y;
      this.posRadData[off + 2] = r.radius;
      this.posRadData[off + 3] = r.widthPx;

      this.colorAlphaData[off] = r.r;
      this.colorAlphaData[off + 1] = r.g;
      this.colorAlphaData[off + 2] = r.b;
      this.colorAlphaData[off + 3] = r.alpha;
    }

    const totalUnlockedHeight =
      Math.min(unlockedChambers, MAX_IMPLEMENTED_CHAMBER) * this.chamberHeight;

    gl.useProgram(this.program);
    gl.uniform2f(this.uViewOrigin, viewport.originX, viewport.originY);
    gl.uniform2f(this.uViewSize, viewport.width, viewport.height);
    gl.uniform2f(this.uWorldBounds, this.worldWidth, totalUnlockedHeight);
    gl.uniform1i(this.uWaveCount, count);
    gl.uniform1f(this.uHighContrast, this.highContrast ? 1.0 : 0.0);
    gl.uniform1f(this.uTime, (effTick * Simulation.fixedDeltaTime) % 1000);
    gl.uniform4fv(this.uWavePosRad, this.posRadData);
    gl.uniform4fv(this.uWaveColorAlpha, this.colorAlphaData);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }
}
