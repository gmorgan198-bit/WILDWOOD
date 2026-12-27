/** The test river, as plain data. Distances in metres, speeds in metres a second. */

/** Height of the still surface: the pool and all of the river, then the stream above the waterfall. */
export const LOWER = -0.55;
export const UPPER = 2.75;

export interface RiverNode { x: number; z: number; half: number; depth: number; current: number; name: string }

/**
 * From the waterfall downstream. Each stretch has its own width, depth and current.
 * To change the river, change these. Ground, water, physics and foam all follow.
 */
export const RIVER: readonly RiverNode[] = [
  { name: 'waterfall pool', x: 25.4, z: -28, half: 6.4, depth: 3.3, current: 0.15 },
  { name: 'run', x: 17.5, z: -26.6, half: 4.2, depth: 1.1, current: 0.8 },
  { name: 'ford', x: 11, z: -24.2, half: 4, depth: 0.3, current: 0.8 },
  { name: 'rapids', x: 4, z: -23.2, half: 3.4, depth: 1.3, current: 1.75 },
  { name: 'deep bend', x: -4, z: -25.2, half: 5, depth: 2.5, current: 0.6 },
  { name: 'deep bend', x: -12, z: -27, half: 5.6, depth: 2.9, current: 0.35 },
  { name: 'glide', x: -20, z: -26, half: 4, depth: 1.4, current: 0.7 },
  { name: 'shallows', x: -27.5, z: -24.2, half: 3.6, depth: 0.45, current: 0.6 },
  { name: 'still pond', x: -36, z: -25, half: 5.4, depth: 1.6, current: 0 },
];

/** The rocky rise the water falls from. Steep towards the pool, a gentle walk up from behind. */
export const HILL = { x: 36.6, z: -28, radius: 6.2, top: UPPER + 0.32, gentle: 8.5, steep: 0.9 } as const;

/** A short stream across its top, from a spring to the lip. */
export const STREAM = { spring: 40, lip: 30.5, z: -28, half: 1.7, depth: 0.62, springHalf: 2.4, current: 1 } as const;

/** Where the falling water lands, how wide it is and what it does to a swimmer. */
export const FALL = { x: 29.2, z: -28, halfWidth: 1.45, reach: 1.7, down: 7, out: 1.5 } as const;

/** Rocks standing in and beside the water: x, z, height of the middle above the surface, size. */
export const RIVER_ROCKS: readonly { x: number; z: number; up: number; size: [number, number, number]; turn: number }[] = [
  { x: 4.6, z: -21.7, up: 0, size: [1.3, 1.5, 1.1], turn: 0.4 },
  { x: 3.1, z: -24.3, up: -0.12, size: [1.1, 1.3, 1.4], turn: 1.7 },
  { x: 6.6, z: -24.6, up: -0.05, size: [0.9, 1.1, 0.9], turn: 2.6 },
  { x: 11.4, z: -22.7, up: 0, size: [0.8, 0.7, 1], turn: 0.9 },
  { x: 12.6, z: -25.6, up: -0.02, size: [1.1, 0.8, 0.8], turn: 2.1 },
  { x: 29.5, z: -31.1, up: 0.1, size: [2, 2.4, 1.9], turn: 0.5 },
  { x: 29.6, z: -24.9, up: 0.15, size: [1.9, 2.5, 2], turn: 1.4 },
  { x: 27.4, z: -33, up: 0, size: [1.5, 1.5, 1.5], turn: 2.2 },
  { x: 30.6, z: -31.5, up: 3.2, size: [1.3, 1.2, 1.2], turn: 0.2 },
  { x: 30.6, z: -24.2, up: 3.2, size: [1.2, 1.3, 1.2], turn: 1.1 },
  { x: -15.6, z: -29.6, up: 0, size: [1.4, 1.2, 1.2], turn: 0.7 },
  { x: -26.5, z: -25.4, up: 0, size: [0.8, 0.7, 0.9], turn: 1.9 },
];

/** Width of the sloping bank, and how far low ground beside it is built up to hold the water in. */
export const BANK = { width: 4, rim: 0.32, fade: 5 } as const;

/** Small travelling waves: height, length, direction and speed. */
export const WAVES: readonly { height: number; length: number; turn: number; speed: number }[] = [
  { height: 0.011, length: 2.3, turn: 0.4, speed: 0.9 },
  { height: 0.008, length: 1.4, turn: 2.2, speed: 0.75 },
  { height: 0.005, length: 0.8, turn: 4.1, speed: 0.6 },
];
