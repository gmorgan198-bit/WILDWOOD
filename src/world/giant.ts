import { MathUtils } from 'three';

/** The great trees at scale 1: this tall, about 1 m in radius above the flare. */
export const GIANT_HEIGHT = 32;

/**
 * Radius of a great tree at an angle and height, both drawn and collided with. The foot
 * spreads into buttresses that die away as the trunk climbs.
 */
export function giantRadius(angle: number, up: number): number {
  const height = Math.max(up, 0);
  const taper = MathUtils.lerp(1, 0.42, Math.min(height / 24, 1)) * (1 - 0.93 * MathUtils.smoothstep(height, 22, GIANT_HEIGHT));
  const rib = (0.5 + 0.5 * Math.cos(angle * 5 + Math.sin(angle * 2 + 0.6) * 1.1)) ** 1.6;
  const foot = Math.exp(-height / 1.35);
  return taper * (1 + 0.07 * rib * Math.exp(-height / 7)) + foot * (0.22 + 0.72 * rib);
}

/** Collision is solid blocks between each two of these heights. */
const LAYERS = [-0.8, 0.12, 0.45, 1, 2, 4, 9, 18, 26, GIANT_HEIGHT] as const;
/** Below this the foot is one block for each buttress, so the folds between them stay open. */
const FOLDED = 4;
const RIBS = 5;
const SIDES = 24;

/** The angles of the folds, found by looking. */
const FOLDS: readonly number[] = Array.from({ length: RIBS }, (_, rib) => {
  let best = 0;
  for (let k = 0; k <= 200; k++) {
    const angle = ((rib + k / 200) / RIBS) * Math.PI * 2;
    if (k === 0 || giantRadius(angle, 0) < giantRadius(best, 0)) best = angle;
  }
  return best;
});

/** The corners of each block, for a tree of this girth and height. */
export function giantBlocks(radius: number, tall: number): Float32Array[] {
  const at = (angle: number, up: number): number[] => {
    const out = giantRadius(angle, up) * radius;
    return [Math.sin(angle) * out, up * tall, Math.cos(angle) * out];
  };
  const block = (angles: readonly number[], low: number, high: number, middle: boolean): Float32Array =>
    new Float32Array([low, high].flatMap((up) => [...angles.flatMap((angle) => at(angle, up)), ...(middle ? [0, up * tall, 0] : [])]));
  const round = Array.from({ length: SIDES }, (_, i) => (i / SIDES) * Math.PI * 2);
  return LAYERS.slice(1).flatMap((high, i) => {
    const low = LAYERS[i] as number;
    if (high > FOLDED) return [block(round, low, high, false)];
    return FOLDS.map((from, rib) => {
      const to = rib === RIBS - 1 ? (FOLDS[0] as number) + Math.PI * 2 : FOLDS[rib + 1] as number;
      return block(Array.from({ length: 8 }, (_, k) => MathUtils.lerp(from, to, k / 7)), low, high, true);
    });
  });
}
