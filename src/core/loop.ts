import { loopSettings } from '../data/settings';

export interface LoopCallbacks {
  /** Advances the simulation by exactly one fixed step. */
  step(stepSeconds: number): void;
  /**
   * Draws one frame.
   * @param alpha 0..1 position between the previous and current step.
   * @param frameSeconds real time since the last frame, clamped.
   */
  render(alpha: number, frameSeconds: number): void;
  /** Reports the unclamped interval between frames and the CPU time spent. */
  measure(intervalMs: number, cpuMs: number): void;
}

/** Fixed-timestep simulation with interpolated rendering. @param capped whether to draw no more often than the usual rate. */
export function startLoop(callbacks: LoopCallbacks, capped: () => boolean): void {
  const { stepSeconds, maxFrameSeconds, cappedRate } = loopSettings;
  const shortest = (1000 / cappedRate) * 0.62;
  let last: number | undefined;
  let accumulator = 0;

  // Time spent in the background is not a frame.
  document.addEventListener('visibilitychange', () => {
    last = undefined;
  });

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    // Only whole ticks of the screen can be left out, so frames stay evenly spaced: every other one at 120 a second.
    if (capped() && last !== undefined && now - last < shortest) return;
    const intervalMs = last === undefined ? 0 : now - last;
    last = now;

    const cpuStart = performance.now();
    const frameSeconds = Math.min(intervalMs / 1000, maxFrameSeconds);
    accumulator += frameSeconds;
    while (accumulator >= stepSeconds) {
      callbacks.step(stepSeconds);
      accumulator -= stepSeconds;
    }
    callbacks.render(accumulator / stepSeconds, frameSeconds);
    if (intervalMs > 0) callbacks.measure(intervalMs, performance.now() - cpuStart);
  };
  requestAnimationFrame(frame);
}
