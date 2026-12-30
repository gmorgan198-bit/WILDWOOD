import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { nearLake, lakeAt } from './lake';
import { BANK, FALL, HILL, LOWER, RIVER, STREAM, UPPER, WAVES } from '../data/river';

const { smoothstep, lerp, clamp } = MathUtils;

/** The river's middle line, sampled every half metre or so, with everything that varies along it. */
interface Course { x: number; z: number; half: number; depth: number; current: number; dx: number; dz: number }

const course: readonly Course[] = (() => {
  const curve = new CatmullRomCurve3(RIVER.map(({ x, z }) => new Vector3(x, 0, z)), false, 'centripetal');
  const steps = (RIVER.length - 1) * 16;
  return Array.from({ length: steps + 1 }, (_, i): Course => {
    const t = i / steps;
    const at = Math.min(Math.floor(t * (RIVER.length - 1)), RIVER.length - 2);
    const k = smoothstep(t * (RIVER.length - 1) - at, 0, 1);
    const [a, b] = [RIVER[at], RIVER[at + 1]] as [typeof RIVER[number], typeof RIVER[number]];
    const { x, z } = curve.getPoint(t);
    const { x: dx, z: dz } = curve.getTangent(t);
    return { x, z, dx, dz, half: lerp(a.half, b.half, k), depth: lerp(a.depth, b.depth, k), current: lerp(a.current, b.current, k) };
  });
})();

const FAR = 9 + Math.max(...RIVER.map(({ half }) => half));
const box = {
  left: Math.min(...course.map(({ x }) => x)) - FAR, right: HILL.x + HILL.radius + HILL.gentle,
  back: Math.min(...course.map(({ z }) => z)) - FAR - 3, front: Math.max(...course.map(({ z }) => z)) + FAR,
};

export interface RiverPlace {
  /** 0 in the middle, 1 at the water's edge, more beyond it. */
  across: number;
  /** Metres past the water's edge, negative in the water. */
  beyond: number;
  half: number;
  depth: number;
  current: number;
  dx: number;
  dz: number;
}

/** Where a point is relative to the river, or null when nowhere near. */
export function placeOnRiver(x: number, z: number, out: RiverPlace): RiverPlace | null {
  if (x < box.left || x > box.right || z < box.back || z > box.front) return null;
  let best = Infinity;
  let found: Course | null = null;
  for (const at of course) {
    // The widest stretch that reaches here wins, so a round pool stays round.
    const beyond = Math.hypot(x - at.x, z - at.z) - at.half;
    if (beyond >= best) continue;
    best = beyond;
    found = at;
  }
  if (!found) return null;
  out.beyond = best;
  out.across = (best + found.half) / found.half;
  out.half = found.half;
  out.depth = found.depth;
  out.current = found.current;
  out.dx = found.dx;
  out.dz = found.dz;
  return out;
}

const place = {} as RiverPlace;

/** How much of a point belongs to the hill, 0..1. */
function onHill(x: number, z: number): number {
  const [dx, dz] = [x - HILL.x, z - HILL.z];
  const far = Math.hypot(dx, dz);
  if (far < HILL.radius) return 1;
  const facingPool = smoothstep(-dx / far, 0.55, 0.85);
  return 1 - smoothstep(far, HILL.radius, HILL.radius + lerp(HILL.gentle, HILL.steep, facingPool));
}

/** Distance past the edge of the stream on the hill, negative in it. */
function beyondStream(x: number, z: number): number {
  const spring = Math.hypot(x - STREAM.spring, z - STREAM.z) - STREAM.springHalf;
  const along = clamp(x, STREAM.lip - 3, STREAM.spring);
  return Math.min(spring, Math.hypot(x - along, z - STREAM.z) - STREAM.half);
}

/** Cuts the river into the ground and raises the hill. Leaves everything else exactly as it was. */
export function shapeGround(x: number, z: number, height: number): number {
  const at = placeOnRiver(x, z, place);
  if (!at) return height;
  let ground = height;
  const rim = Math.max(height, LOWER + BANK.rim);
  if (at.beyond < 0) ground = LOWER - at.depth * (1 - at.across ** 2) ** 2;
  else if (at.beyond < BANK.width) ground = lerp(LOWER, rim, smoothstep(at.beyond, 0, BANK.width));
  else if (at.beyond < BANK.width + BANK.fade) ground = lerp(rim, height, smoothstep(at.beyond, BANK.width, BANK.width + BANK.fade));
  const hill = onHill(x, z);
  if (hill === 0) return ground;
  const beyond = beyondStream(x, z);
  const top = beyond < 0
    ? UPPER - STREAM.depth * (1 - (1 + Math.max(beyond, -STREAM.half) / STREAM.half) ** 2) ** 2
    : lerp(UPPER, HILL.top, smoothstep(beyond, 0, 1.6));
  return lerp(ground, top, hill);
}

/** Close enough to the water that nothing else should be placed there. */
export function nearWater(x: number, z: number, margin: number): boolean {
  if (nearLake(x, z, margin)) return true;
  const at = placeOnRiver(x, z, place);
  return at !== null && (at.beyond < margin || onHill(x, z) > 0);
}

/** Height of the still water over a point of the ground, or a little below the ground when there is none. */
export function waterLevel(x: number, z: number, ground: number): number {
  // Never far below, or the jump would show as specks along the edges of triangles.
  const none = ground - 0.6;
  if (ground > UPPER - STREAM.depth - 0.1) return beyondStream(x, z) < 1.6 ? UPPER : none;
  // Not on the cliff between the two.
  if (ground > LOWER + 1) return none;
  const at = placeOnRiver(x, z, place);
  return at && at.beyond < BANK.width * 0.95 ? LOWER : none;
}

export interface WaterReading {
  /** Height of the surface, waves included. */
  surface: number;
  flowX: number;
  flowZ: number;
  /** Push from falling water, metres a second squared. */
  down: number;
  /** Whether it is a lake: still, clear and deep. */
  lake: boolean;
}

/** Finds the water at a place. The same small waves are drawn by the surface shader. */
export class River {
  private clock = 0;
  private readonly at = {} as RiverPlace;
  private readonly reading: WaterReading = { surface: 0, flowX: 0, flowZ: 0, down: 0, lake: false };

  get time(): number {
    return this.clock;
  }

  step(dt: number): void {
    this.clock += dt;
  }

  wave(x: number, z: number): number {
    let height = 0;
    for (const wave of WAVES) {
      const along = x * Math.cos(wave.turn) + z * Math.sin(wave.turn);
      height += wave.height * Math.sin(((along - wave.speed * this.clock) * Math.PI * 2) / wave.length);
    }
    return height;
  }

  /** Water over or around a point, or null. The result is reused by the next call. */
  read(x: number, y: number, z: number): WaterReading | null {
    const { reading } = this;
    reading.down = 0;
    const lake = lakeAt(x, z, 0);
    reading.lake = lake !== null;
    if (lake) {
      reading.surface = lake.lake.level + this.wave(x, z);
      reading.flowX = reading.flowZ = 0;
      return reading;
    }
    if (y > UPPER - STREAM.depth - 0.6 && x > STREAM.lip - 0.1) {
      if (beyondStream(x, z) >= 0) return null;
      reading.surface = UPPER + this.wave(x, z) * 0.5;
      // Still at the spring, quickest at the lip.
      reading.flowX = -STREAM.current * lerp(1.5, 0.15, smoothstep(x, STREAM.lip, STREAM.spring));
      reading.flowZ = 0;
      return reading;
    }
    const at = placeOnRiver(x, z, this.at);
    if (!at || at.beyond >= 0) return null;
    reading.surface = LOWER + this.wave(x, z);
    // Quickest in the middle, slow along the banks.
    const speed = at.current * (1 - at.across ** 2 * 0.8);
    reading.flowX = at.dx * speed;
    reading.flowZ = at.dz * speed;
    const [dx, dz] = [x - FALL.x, z - FALL.z];
    const far = Math.hypot(dx, Math.max(Math.abs(dz) - FALL.halfWidth, 0));
    const under = 1 - smoothstep(far, FALL.reach * 0.4, FALL.reach);
    reading.down = FALL.down * under;
    // It drives the water away from where it lands.
    const push = FALL.out * (1 - smoothstep(far, 0.3, 4));
    reading.flowX -= push * (dx > 0.3 ? -0.3 : 1);
    reading.flowZ += push * clamp(dz * 0.4, -0.6, 0.6);
    return reading;
  }
}
