import { Color, Euler, MathUtils, Matrix4, Vector3 } from 'three';
import type { GreatTree } from '../../world/canopy';
import type { Giant } from '../../world/forest';
import { giantRadius } from '../../world/giant';
import { groundHeight, type Log, type Rock, type Tree } from '../../world/layout';
import type { Planted } from './scatter';

const { lerp } = MathUtils;
export const UP = new Vector3(0, 1, 0);

/** Lightest and least coloured to most: what one tree differs by from the next. */
export const barkTint = (n: number): Color => new Color().setHSL(0.045 + n * 0.03, 0.12, 0.72 + n * 0.2);

export function place(x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, up = UP): Matrix4 {
  const matrix = new Matrix4().makeRotationY(yaw);
  if (up !== UP) {
    const side = new Vector3(1, 0, 0).cross(up).normalize();
    matrix.premultiply(new Matrix4().makeBasis(new Vector3().crossVectors(up, side), up, side));
  }
  return matrix.scale(new Vector3(sx, sy, sz)).setPosition(x, y, z);
}

export const giantTrunk = ({ x, y, z, radius, tall, yaw, tint }: Giant): Planted => ({ matrix: place(x, y, z, yaw, radius, tall, radius), colour: barkTint(tint) });
export const giantCrown = ({ x, y, z, tall, yaw, tint }: Giant): Planted => ({ matrix: place(x, y, z, yaw, 1, tall, 1), colour: new Color().setHSL(0.27, 0.12, 0.6 + tint * 0.25) });
/** The bark of larches is paler. */
export const slimTrunk = ({ x, y, z, scale, yaw, tint, larch }: Tree): Planted => ({ matrix: place(x, y, z, yaw, scale, scale, scale), colour: larch ? new Color(0.95, 1.35, 1.7).multiplyScalar(1.1 + tint * 0.4) : new Color().setHSL(0.09, 0.08, 0.5 + tint * 0.25) });
export const slimCrown = ({ x, y, z, scale, yaw, tint }: Tree): Planted => ({ matrix: place(x, y, z, yaw, scale, scale, scale), colour: new Color().setHSL(0.24, 0.16, 0.72 + tint * 0.26) });
/** From old gold to a little green still. */
export const larchCrown = ({ x, y, z, scale, yaw, tint }: Tree): Planted => ({ matrix: place(x, y, z, yaw, scale, scale, scale), colour: new Color(4.6 - tint * 1.6, 1.45, 0.2) });
/** Crowns of the great branching trees begin above the highest place they can be climbed to. */
export const climberCrown = ({ x, z, height }: GreatTree): Planted => ({ matrix: place(x, groundHeight(x, z), z, x, 1, height / 27, 1), colour: new Color().setHSL(0.25, 0.14, 0.82) });

export const rockOf = ({ x, y, z, size, turn }: Rock): Planted => ({ matrix: new Matrix4().makeRotationFromEuler(new Euler(...turn)).scale(new Vector3(...size)).setPosition(x, y, z) });

/** The spreading foot of a tree with a round trunk. */
export function roots(x: number, y: number, z: number, size: number): Planted {
  return { matrix: place(x, y, z, x * 7 + z, size, size, size), colour: barkTint(0.5) };
}

/** Roots on a hill, which spread along its slope. `reach` is how far out they go. */
export function rootsOnSlope(x: number, z: number, yaw: number, sizes: readonly [number, number, number], reach: number, colour: Color): Planted {
  const up = new Vector3(groundHeight(x - reach, z) - groundHeight(x + reach, z), reach * 2, groundHeight(x, z - reach) - groundHeight(x, z + reach)).normalize();
  // Let down until none of them hangs over a dip.
  const middle = groundHeight(x, z);
  let y = middle;
  for (let k = 0; k < 16; k++) {
    const far = reach * (k % 2 ? 1 : 0.6);
    const [dx, dz] = [Math.sin(k * 0.3927) * far, Math.cos(k * 0.3927) * far];
    y = Math.min(y, groundHeight(x + dx, z + dz) + (up.x * dx + up.z * dz) / up.y);
  }
  return { matrix: place(x, y, z, yaw, ...sizes, up), colour };
}

/** Somewhere small plants do not grow, and how far round. */
export interface Taken { x: number; z: number; r: number }

export function takenBy({ giants, trees, rocks, logs }: { giants: readonly Giant[]; trees: readonly Tree[]; rocks: readonly Rock[]; logs: readonly Log[] }): { trees: Taken[]; rocks: Taken[]; logs: Taken[] } {
  return {
    trees: [...giants.map(({ x, z, radius }) => ({ x, z, r: radius * 1.75 })), ...trees.map(({ x, z }) => ({ x, z, r: 0.45 }))],
    rocks: rocks.map(({ x, z, size }) => ({ x, z, r: Math.max(size[0], size[2]) * 0.5 })),
    logs: logs.flatMap(({ position: [x, , z], length, radius, yaw }) => [-0.4, -0.2, 0, 0.2, 0.4].map((k) => ({ x: x + Math.cos(yaw) * length * k, z: z - Math.sin(yaw) * length * k, r: radius + 0.25 }))),
  };
}

/** One small plant, leaning a little with the slope and smaller where growth is thin. */
export function plant(random: () => number, x: number, z: number, growth: number, size: readonly [number, number], light: readonly [number, number]): Planted {
  const scale = lerp(...size, random()) * lerp(0.7, 1, growth);
  const y = groundHeight(x, z) - 0.03;
  const tilt = new Vector3(groundHeight(x - 0.3, z) - groundHeight(x + 0.3, z), 0.6, groundHeight(x, z - 0.3) - groundHeight(x, z + 0.3)).normalize().lerp(UP, 0.4).normalize();
  return { matrix: place(x, y, z, random() * 7, scale, scale * lerp(0.85, 1.15, random()), scale, tilt), colour: new Color().setHSL(lerp(0.18, 0.27, random()), 0.2, lerp(...light, random())) };
}

const [out, up, side] = [new Vector3(), new Vector3(), new Vector3()];

/** Shaggy moss on the shaded and leaning sides of a great trunk, thickest at the foot. */
export function mossOn({ x, y, z, radius, tall, yaw }: Giant, random: () => number): Planted[] {
  const tufts: Planted[] = [];
  for (let i = 0; i < 900; i++) {
    const [angle, high] = [random() * Math.PI * 2, 6.5 * random() ** 2.1];
    const world = angle + yaw;
    // The same side as the flat moss drawn on the bark, and the ridges more than the folds.
    const facing = (Math.sin(world) * -0.55 + Math.cos(world) * 0.83) * 0.5 + 0.5;
    const ridge = giantRadius(angle, high) / giantRadius(angle + 0.3, high) + giantRadius(angle, high) / giantRadius(angle - 0.3, high) - 2;
    if (random() > facing * 0.65 + Math.exp(-high / 1.5) * 0.4 + ridge * 0.9 - 0.12) continue;
    const wide = giantRadius(angle, high) * radius;
    const slope = ((giantRadius(angle, Math.max(high - 0.1, 0)) - giantRadius(angle, high + 0.1)) * radius) / (0.2 * tall);
    const turn = (giantRadius(angle + 0.03, high) - giantRadius(angle - 0.03, high)) / 0.06 / giantRadius(angle, high);
    out.set(Math.sin(world) - Math.cos(world) * turn, slope * 0.7, Math.cos(world) + Math.sin(world) * turn).normalize();
    const size = lerp(0.26, 0.5, random()) * lerp(1, 1.35, radius / 1.75);
    side.crossVectors(UP, out).normalize();
    up.crossVectors(out, side).normalize();
    tufts.push({
      matrix: new Matrix4().makeBasis(side, up, out).scale(new Vector3(size, size, size)).setPosition(x + Math.sin(world) * wide, y + high * tall, z + Math.cos(world) * wide),
      colour: new Color().setHSL(lerp(0.19, 0.24, random()), 0.5, lerp(0.8, 1, random())),
    });
  }
  return tufts;
}
