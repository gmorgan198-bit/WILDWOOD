/** The crag and what makes rock climbable. Distances in metres, times in seconds. */
export const cragConfig = {
  x: -39, z: 14,
  /** Height above its own foot, which stands this far under the ground. */
  height: 13.5, sunk: 1,
  /** Radius half way up, how much it spreads at the foot, and how much its outline wanders. */
  radius: 6.9, spread: 2.2, wander: 2.1,
  /** Beds of rock: height of each, and how far each is set back from the one below. */
  bed: { height: 2.35, back: 0.36, lip: 0.34 },
  /** Here and there a bed is set back this much further, wide enough to walk along. */
  shelf: 0.6,
  /** Points round and up the drawn shape. Every other one is used for collision and for lighter settings. */
  around: 1000, up: 420, cap: 34,
  /** Nothing else grows or stands within this distance of its middle. */
  clear: 9.4,
  ferns: 620,
  /** The way there, from the trail beyond the grove. */
  trail: [[-16, -4], [-21, 1.5], [-25.5, 7], [-30.2, 11.4]],
} as const;

/** The cliff behind the waterfall pool: the part of the ground that is climbed as rock. */
export const cliffConfig = { x: 30.2, z: -28, reach: 8.5 } as const;

/** Loose rocks at least this tall can be climbed. Lower ones are hopped onto. */
export const BOULDER_HEIGHT = 2;

/** What differs from climbing a tree. Everything else is in `climbing.ts`. */
export const rockConfig = {
  /** Places round the body where the rock is felt for: to its side, and ahead. It lies over what is smaller than this. */
  feel: [[0, 0], [0, 0.3], [0, -0.22], [0.14, 0.14], [-0.14, 0.14], [0.14, -0.1], [-0.14, -0.1]],
  /** How fast the body turns to lie along the rock, and is lifted clear of a bump and let down after it. */
  turnRate: 11, lift: { up: 16, down: 3.5, most: 0.22 },
  /** Fastest the body moves in or out to follow the rock, m/s. */
  follow: 1.4,
  /** Rock at least this steep is climbed: the most its outward direction may point up. */
  steep: 0.62,
  /** Where it looks for a face to climb: ahead of the middle of the body, and above it. */
  look: [[0, 0], [0.2, 0.15], [0.35, 0.3], [0.5, 0.2]],
  /** Rock must go on this far above the soles to be worth climbing from the ground, or catching in a jump. */
  least: { ground: 0.5, air: 0.25 },
  /** Standing up on a ledge or the top: how flat the body must lie, how long it waits when the stick is let go, and the move. */
  stand: { flat: 0.5, pause: 0.18, seconds: 0.34, level: 0.17, ahead: 1.1 },
  /** Going over an edge from above: how far ahead it may be, how deep a drop counts, and the speed over it. */
  over: { reach: [0.3, 0.45, 0.6, 0.75], drop: 0.95, speed: 0.75, longest: 2.6 },
  /** Out of the water, the hold is this far above the middle of the body. */
  fromWater: 0.42,
} as const;
