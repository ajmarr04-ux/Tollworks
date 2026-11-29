import { MAX_IMPLEMENTED_CHAMBER } from '../core/crystalSystem';
import type { Vec2 } from '../core/types';

export interface CameraViewport {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/**
 * Vertical pan & pinch-zoom camera for the multi-chamber cavern (Spec Section 2 & 9).
 * Zoom range: 0.5x..1.5x. Always horizontally centered on the 390u cavern.
 */
export class CameraController {
  private readonly worldWidth: number;
  private readonly chamberHeight: number;
  private zoom = 1.0;
  private yBottom = 0;
  private targetYBottom: number | null = null;
  private aspect = 700 / 390; // height / width
  private unlockedChambers = 1;
  private lidBroken = false;

  constructor(worldWidth: number, chamberHeight: number) {
    this.worldWidth = worldWidth;
    this.chamberHeight = chamberHeight;
  }

  get currentZoom(): number {
    return this.zoom;
  }

  get currentYBottom(): number {
    return this.yBottom;
  }

  setViewportPixels(pixelW: number, pixelH: number): void {
    if (pixelW > 0 && pixelH > 0) {
      this.aspect = pixelH / pixelW;
      this.clampY();
    }
  }

  setUnlockedChambers(count: number): void {
    this.unlockedChambers = Math.max(1, Math.min(count, MAX_IMPLEMENTED_CHAMBER));
    this.clampY();
  }

  setLidBroken(broken: boolean): void {
    this.lidBroken = broken;
    this.clampY();
  }

  panToDaylight(immediate = false): void {
    this.lidBroken = true;
    const skyY = MAX_IMPLEMENTED_CHAMBER * this.chamberHeight + 240;
    this.panToWorldY(skyY, immediate);
  }

  getViewport(): CameraViewport {
    const width = this.worldWidth / this.zoom;
    const height = width * this.aspect;
    const originX = (this.worldWidth - width) * 0.5;
    return {
      originX,
      originY: this.yBottom,
      width,
      height
    };
  }

  panByWorldDeltaY(deltaY: number): void {
    this.targetYBottom = null;
    this.yBottom += deltaY;
    this.clampY();
  }

  setZoom(nextZoom: number): void {
    const prevCenterY = this.yBottom + this.getViewport().height * 0.5;
    this.zoom = Math.min(Math.max(nextZoom, 0.5), 1.5);
    const nextHeight = this.getViewport().height;
    this.yBottom = prevCenterY - nextHeight * 0.5;
    this.targetYBottom = null;
    this.clampY();
  }

  panToWorldY(centerY: number, immediate = false): void {
    const vp = this.getViewport();
    const desiredBottom = Math.min(
      Math.max(centerY - vp.height * 0.5, 0),
      this.maxYBottom()
    );
    if (immediate) {
      this.yBottom = desiredBottom;
      this.targetYBottom = null;
    } else {
      this.targetYBottom = desiredBottom;
    }
  }

  snapToBell(immediate = false): void {
    this.zoom = 1.0;
    if (immediate) {
      this.yBottom = 0;
      this.targetYBottom = null;
    } else {
      this.targetYBottom = 0;
    }
  }

  update(dt: number): void {
    if (this.targetYBottom === null) return;
    const diff = this.targetYBottom - this.yBottom;
    if (Math.abs(diff) < 0.5) {
      this.yBottom = this.targetYBottom;
      this.targetYBottom = null;
      return;
    }
    const alpha = 1 - Math.exp(-8.5 * dt);
    this.yBottom += diff * alpha;
    this.clampY();
  }

  screenToWorld(clientX: number, clientY: number, rect: DOMRect): Vec2 {
    const vp = this.getViewport();
    const u = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const v = rect.height > 0 ? 1 - (clientY - rect.top) / rect.height : 0.5;
    return {
      x: vp.originX + u * vp.width,
      y: vp.originY + v * vp.height
    };
  }

  worldToScreen(worldX: number, worldY: number, rect: DOMRect): Vec2 {
    const vp = this.getViewport();
    const u = (worldX - vp.originX) / vp.width;
    const v = (worldY - vp.originY) / vp.height;
    return {
      x: rect.left + u * rect.width,
      y: rect.top + (1 - v) * rect.height
    };
  }

  private maxYBottom(): number {
    const skyBonus = this.lidBroken ? 520 : 0;
    const totalHeight = this.unlockedChambers * this.chamberHeight + skyBonus;
    const vpHeight = (this.worldWidth / this.zoom) * this.aspect;
    return Math.max(0, totalHeight - vpHeight * 0.88);
  }

  private clampY(): void {
    const maxB = this.maxYBottom();
    if (this.yBottom < 0) this.yBottom = 0;
    if (this.yBottom > maxB) this.yBottom = maxB;
  }
}
