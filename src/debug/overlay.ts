import type { WebGLRenderer } from 'three';
import type { CharacterView } from '../character/character';
import { budget } from '../data/settings';
import { version } from '../ui/updateNotice';

const REFRESH_MS = 250;

/** Text overlay, updated four times a second so it barely affects what it measures. */
export class DebugOverlay {
  private frames = 0;
  private elapsedMs = 0;
  private worstMs = 0;
  private cpuTotalMs = 0;

  constructor(
    private readonly element: HTMLElement,
    private readonly renderer: WebGLRenderer,
    private readonly character: CharacterView,
  ) {
    element.textContent = 'measuring...';
  }

  record(intervalMs: number, cpuMs: number): void {
    this.frames++;
    this.elapsedMs += intervalMs;
    this.worstMs = Math.max(this.worstMs, intervalMs);
    this.cpuTotalMs += cpuMs;
    if (this.elapsedMs >= REFRESH_MS) this.show();
  }

  private show(): void {
    const { calls, triangles } = this.renderer.info.render;
    const { width, height } = this.renderer.domElement;
    const { speed, verticalSpeed, grounded, groundNormal, state } = this.character;
    const slope = Math.round((Math.acos(Math.min(groundNormal.y, 1)) * 180) / Math.PI);
    const averageMs = this.elapsedMs / this.frames;
    this.element.textContent = [
      `fps        ${(1000 / averageMs).toFixed(0)}`,
      `frame      ${averageMs.toFixed(1)} ms (worst ${this.worstMs.toFixed(1)})`,
      `cpu        ${(this.cpuTotalMs / this.frames).toFixed(1)} ms`,
      `draw calls ${calls}${calls > budget.drawCalls ? ' OVER' : ''}`,
      `triangles  ${triangles.toLocaleString('en-GB')}${triangles > budget.triangles ? ' OVER' : ''}`,
      `render     ${width}x${height} @${this.renderer.getPixelRatio()}`,
      `velocity   ${speed.toFixed(1)} m/s, up ${verticalSpeed.toFixed(1)}`,
      `grounded   ${grounded ? `yes, slope ${slope}°` : 'no'}`,
      `state      ${state}`,
      `version    ${version}`,
    ].join('\n');
    this.frames = 0;
    this.elapsedMs = 0;
    this.worstMs = 0;
    this.cpuTotalMs = 0;
  }
}
