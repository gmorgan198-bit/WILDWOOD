import { MathUtils } from 'three';
import { forestConfig as config } from '../data/forest';
import { cragConfig } from '../data/rocks';
import { GREAT_TREES } from './canopy';
import { CLEARINGS } from './glade';
import { GIANT_HEIGHT } from './giant';
import { GROVE } from './grove';
import { nearWater } from './river';

/** A great tree: girth and height as multiples of the shape in giant.ts. */
export interface Giant { x: number; y: number; z: number; radius: number; tall: number; yaw: number; tint: number }

type Spot = { x: number; z: number };

const { smoothstep } = MathUtils;
/** The Elder's glade, kept clear of other great trees. */
const COURSE = { left: 4, right: 21, back: -9, front: 8 } as const;

const inCourse = (x: number, z: number, margin: number): boolean =>
  x > COURSE.left - margin && x < COURSE.right + margin && z > COURSE.back - margin && z < COURSE.front + margin;

/** The way to the crag. Kept apart from the older trails, as the great trees were planted round those. */
export const toCrag = (x: number, z: number): number => fromTrail(x, z, [cragConfig.trail]);

/** Distance to the nearest trail. */
export function fromTrail(x: number, z: number, trails: readonly (readonly (readonly [number, number])[])[] = config.trails): number {
  let best = Infinity;
  for (const trail of trails) {
    for (let i = 0; i < trail.length - 1; i++) {
      const [ax, az] = trail[i] as readonly [number, number];
      const [bx, bz] = trail[i + 1] as readonly [number, number];
      const [dx, dz] = [bx - ax, bz - az];
      const t = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

/** Smooth patches, -1 to 1, that decide where things grow thickly. */
export function patches(x: number, z: number): number {
  return Math.sin(x * 0.31 + Math.sin(z * 0.23) * 1.7) * 0.5 + Math.sin(z * 0.37 - Math.sin(x * 0.19) * 2.1 + 1.3) * 0.5;
}

/** 0 on bare trails and in the open middle of clearings, 1 in deep undergrowth. `crag` counts the trail to it. */
export function undergrowth(x: number, z: number, crag = true): number {
  const trail = smoothstep(Math.min(fromTrail(x, z), crag ? toCrag(x, z) : Infinity) + patches(x * 3, z * 3) * 0.3, config.trailWidth * 0.8, config.trailWidth * 2.6);
  let open = 1;
  for (const { x: cx, z: cz, radius } of [{ ...GROVE, radius: 4 }, ...CLEARINGS]) open = Math.min(open, smoothstep(Math.hypot(x - cx, z - cz), radius * 0.35, radius));
  return trail * (0.3 + 0.7 * open) * smoothstep(Math.hypot(x, z), 1.5, 5);
}

/** Great trees, well spread, leaving every route and the open ground of the clearings free. */
export function plantGiants(random: () => number, groundHeight: (x: number, z: number) => number): Giant[] {
  const { radius: [thin, thick], height: [low, high], gap, count, reach, margin, start } = config.giants;
  const giants: Giant[] = [];
  const chosen = config.giants.chosen;
  const free = ({ x, z }: Spot, radius: number): boolean => {
    // The flare is about twice as wide as the trunk.
    const room = radius * 1.9 + margin;
    return Math.hypot(x, z) > start + room && !inCourse(x, z, room) && !nearWater(x, z, 1.4 + room)
      && fromTrail(x, z) > config.trailWidth + room
      && [GROVE, ...CLEARINGS].every((c) => Math.hypot(x - c.x, z - c.z) > c.radius + room)
      && GREAT_TREES.every((tree) => Math.hypot(x - tree.x, z - tree.z) > tree.radius + room + 2.6)
      && giants.every((other) => Math.hypot(x - other.x, z - other.z) > gap);
  };
  for (let tries = 0; tries < count * 60 && giants.length < count; tries++) {
    const [far, angle] = [Math.sqrt(random()) * reach, random() * Math.PI * 2];
    const set = chosen[giants.length];
    const spot = set ? { x: set[0], z: set[1] } : { x: Math.cos(angle) * far, z: Math.sin(angle) * far };
    const radius = set ? set[2] : MathUtils.lerp(thin, thick, random() ** 1.4);
    const [tall, yaw, tint] = [MathUtils.lerp(low, high, random()) / GIANT_HEIGHT, random() * Math.PI * 2, random()];
    if (!set && !free(spot, radius)) continue;
    // Set at the lowest ground under it, so no part of the foot hangs in the air.
    let y = Infinity;
    for (let k = 0; k < 8; k++) y = Math.min(y, groundHeight(spot.x + Math.sin(k * 0.785) * radius, spot.z + Math.cos(k * 0.785) * radius));
    giants.push({ ...spot, y, radius, tall, yaw, tint });
  }
  return giants;
}
