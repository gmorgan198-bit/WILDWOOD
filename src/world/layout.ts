import { MathUtils } from 'three';
import { CANOPY_VINES, createCanopy, GREAT_TREES } from './canopy';
import { CLEARINGS, createGlade, VINES } from './glade';
import { createGrove, GROVE } from './grove';
import { LOWER, RIVER_ROCKS } from '../data/river';
import { cragConfig } from '../data/rocks';
import { worldConfig } from '../data/world';
import { type Giant, plantGiants } from './forest';
import { shapeLake } from './lake';
import type { LimbData } from './limb';
import { nearWater, shapeGround } from './river';
import type { VineData } from './vine';

/**
 * Where everything in the test world is, as plain data. Rendering and physics
 * both build from this, so what you see is what you collide with.
 */
export interface Tree { x: number; y: number; z: number; scale: number; yaw: number; tint: number; /** A pale larch with golden needles. */ larch?: boolean }
export interface Rock { x: number; y: number; z: number; size: [number, number, number]; turn: [number, number, number] }
export interface Block { position: [number, number, number]; size: [number, number, number]; pitch: number }
export interface Log { position: [number, number, number]; radius: number; length: number; yaw: number; /** Lift of one end, in radians. */ pitch?: number }

export interface WorldLayout { river: boolean; trees: Tree[]; giants: Giant[]; rocks: Rock[]; riverRocks: Rock[]; blocks: Block[]; logs: Log[]; limbs: LimbData[]; vines: readonly VineData[] }

export const GROUND_SIZE = 160;
export const GROUND_SEGMENTS = 120;
/** Trunk shape at scale 1, shared by the mesh and its collider. */
export const TRUNK = { height: 5, bottom: 0.34, top: 0.16 } as const;
export const SWING_FRAME = { x: -3.5, z: -4 } as const;

const WORLD_RADIUS = 58;
/** Old trees come down across the forest floor, to run along or jump. */
const FALLEN = [
  { x: 9.6, z: 15.8, radius: 0.42, length: 5.4, yaw: 0.9 },
  { x: -6.6, z: 11.5, radius: 0.55, length: 6.5, yaw: -0.35 },
  { x: -15.5, z: -19, radius: 0.5, length: 6, yaw: 0.2 },
  { x: 14.5, z: 31.5, radius: 0.6, length: 7, yaw: -0.8 },
  { x: -17.5, z: -7, radius: 0.45, length: 5, yaw: 1.2 },
] as const;

/** Mossy stones to hop up, beside the Elder. */
const OUTCROP: readonly { x: number; z: number; up: number; size: readonly [number, number, number]; turn: number }[] = [
  { x: 7.4, z: -5.4, up: 0, size: [1.9, 0.9, 1.6], turn: 0.4 }, { x: 9, z: -6.1, up: 0.15, size: [2, 1.6, 1.9], turn: 1.9 },
  { x: 10.7, z: -6.7, up: 0.4, size: [2.2, 2.3, 2], turn: 2.8 }, { x: 12.3, z: -7.3, up: 0.6, size: [2, 3.1, 2.1], turn: 0.9 },
  { x: 8.6, z: -7.6, up: 0, size: [1.4, 1, 1.3], turn: 2.2 }, { x: 16.8, z: 3.4, up: 0, size: [1.5, 1.2, 1.7], turn: 1.2 },
];

/** A fallen trunk propped against the Elder: a way up without climbing. */
function leaning(groundHeight: (x: number, z: number) => number): Log {
  const [ax, az, bx, bz, top, radius] = [2.6, 0.8, 12, -0.7, 3.7, 0.5];
  const low = groundHeight(ax, az) - radius * 0.95;
  const flat = Math.hypot(bx - ax, bz - az);
  const rise = groundHeight(bx, bz) + top - low;
  return {
    position: [(ax + bx) / 2, low + rise / 2, (az + bz) / 2], radius, length: Math.hypot(flat, rise),
    yaw: Math.atan2(az - bz, bx - ax), pitch: Math.atan2(rise, flat),
  };
}

/** The rolling ground before the river was cut into it, and the hills beyond the first wood. */
export function rollingHeight(x: number, z: number): number {
  const rolling = Math.sin(x * 0.16) * Math.cos(z * 0.13) * 0.9 + Math.sin((x + z) * 0.37) * 0.18;
  const { begin, full, broad, short } = worldConfig.hills;
  const out = Math.max(Math.abs(x), Math.abs(z));
  if (out <= begin) return rolling * MathUtils.smoothstep(Math.hypot(x, z), 2, 12);
  const hills = broad * Math.sin(x * 0.021 + 1.3 * Math.sin(z * 0.013)) * Math.cos(z * 0.019 + 1.1 * Math.sin(x * 0.011)) + short * Math.sin((x - z) * 0.043 + 2);
  return rolling + hills * MathUtils.smoothstep(out, begin, full);
}

/** The land before the lakes were hollowed out of it. */
export const riverGround = (x: number, z: number): number => shapeGround(x, z, rollingHeight(x, z));

export function groundHeight(x: number, z: number): number {
  return shapeLake(x, z, riverGround(x, z));
}

/** On or right beside the crag. */
export const nearCrag = (x: number, z: number, margin = 0): boolean => Math.hypot(x - cragConfig.x, z - cragConfig.z) < cragConfig.clear + margin;

/** `river` false gives the land as it was before the river, for replaying recordings made there. */
export function createLayout(river = true): WorldLayout {
  const groundHeight = river ? riverGround : rollingHeight;
  const random = seededRandom(7);
  const place = (inner: number): [number, number, number] => {
    for (;;) {
      const radius = Math.sqrt(MathUtils.lerp(inner ** 2, WORLD_RADIUS ** 2, random()));
      const angle = random() * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      // Keep the obstacle course clear.
      if (x > 4 && x < 21 && z > -9 && z < 8) continue;
      return [x, groundHeight(x, z), z];
    }
  };

  const trees = Array.from({ length: 140 }, (): Tree => {
    const [x, y, z] = place(9);
    return { x, y, z, scale: 0.75 + random() * 0.7, yaw: random() * Math.PI * 2, tint: random() };
  });
  const rocks = Array.from({ length: 50 }, (): Rock => {
    const [x, y, z] = place(5);
    return {
      x, y, z,
      size: [0.6 + random(), 0.4 + random() * 0.6, 0.6 + random()],
      turn: [random() * 3, random() * 3, random() * 3],
    };
  });

  // Obstacle course: ramps to run up, then blocks to jump onto.
  const ramp = (x: number, degrees: number): Block => ({
    position: [x, groundHeight(x, 2) + Math.sin(MathUtils.degToRad(degrees)) * 2 - 0.12, 2],
    size: [1.8, 0.3, 4.4],
    pitch: MathUtils.degToRad(degrees),
  });
  const step = (x: number, height: number): Block => ({
    position: [x, groundHeight(x, -5) + height - 0.75, -5],
    size: [1.7, 1.5, 1.7],
    pitch: 0,
  });
  // Cleared after placing, so everything outside the clearings stays where it was.
  const outside = ({ x, z }: { x: number; z: number }): boolean =>
    [GROVE, ...CLEARINGS].every((clearing) => Math.hypot(x - clearing.x, z - clearing.z) > clearing.radius)
    && !(river && nearWater(x, z, 3));
  // The great climbing trees came after the river too.
  const canopy = river ? GREAT_TREES : [];
  const giants = river ? plantGiants(seededRandom(19), groundHeight) : [];
  // Slender trees fill in between the great ones, but never through them.
  const apart = ({ x, z }: { x: number; z: number }): boolean => giants.every((giant) => Math.hypot(x - giant.x, z - giant.z) > giant.radius * 2 + 0.8)
    && canopy.every((tree) => Math.hypot(x - tree.x, z - tree.z) > tree.radius + 1.6);
  return {
    river,
    // The crag came last, so only what stood in its way has gone.
    trees: trees.filter((tree) => outside(tree) && apart(tree) && !(river && nearCrag(tree.x, tree.z))),
    giants,
    rocks: [...rocks.filter((rock) => outside(rock) && apart(rock) && !(river && nearCrag(rock.x, rock.z))), ...(river ? OUTCROP : []).map(({ x, z, up, size, turn }): Rock =>
      ({ x, y: groundHeight(x, z) + up, z, size: [...size], turn: [turn * 0.3, turn, 0] }))],
    riverRocks: (river ? RIVER_ROCKS : []).map(({ x, z, up, size, turn }): Rock => ({ x, y: LOWER + up, z, size, turn: [turn * 0.4, turn, turn * 0.3] })),
    limbs: [...createGrove(groundHeight), ...createGlade(groundHeight), ...(river ? createCanopy(groundHeight) : [])],
    vines: river ? [...VINES, ...CANOPY_VINES] : VINES,
    // The first movement course. Rocks and a leaning trunk stand there now.
    blocks: river ? [] : [ramp(7, 15), ramp(10, 28), ramp(13, 40), ramp(16, 60), step(7, 0.1), step(9.3, 0.4), step(11.6, 0.8), step(13.9, 1.15)],
    logs: [
      { position: [2.5, 0.16, 4.5], radius: 0.18, length: 3, yaw: 0.3 },
      { position: [-3, groundHeight(-3, 5) + 0.24, 5], radius: 0.27, length: 3.6, yaw: -0.5 },
      ...(river ? FALLEN : []).map(({ x, z, radius, length, yaw }): Log => ({
        // Lies at the height of the ground under its middle, sunk in a little.
        position: [x, groundHeight(x, z) + radius * 0.72, z], radius, length, yaw,
      })),
      ...(river ? [leaning(groundHeight)] : []),
    ],
  };
}

/** Mulberry32: the same layout every load, so measurements are comparable. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
