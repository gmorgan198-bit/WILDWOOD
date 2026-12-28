/** Climbing feel. Distances in metres, times in seconds, angles in radians. */
export const climbingConfig = {
  /** Up, sideways and backing down, at a steady climb and at a scramble. */
  speed: {
    climb: { up: 0.55, side: 0.34, down: 0.45 },
    scramble: { up: 1.65, side: 0.5, down: 0.9 },
  },
  /** Head-first. Slower than climbing up, as real descents are. */
  descend: { climb: 0.48, scramble: 1.25 },
  /** Holding the stick down this long, this high up, turns head-first. A short pull backs down. */
  flip: { hold: 0.4, push: 0.5, minHeight: 0.95, seconds: 0.85, back: 0.3 },
  accelerate: { rate: 5, max: 5 },
  /** Claws hold at once, so stopping is quicker than starting. */
  stop: { rate: 11, max: 9 },
  /** Slowing on nearing a branch or the top of a trunk, in m/s squared. */
  stopEarly: 2.5,
  /** How far the body turns towards a diagonal, and how fast. */
  lean: { up: 0.6, down: 0.35, rate: 5 },

  /** From the middle of the body to the soles, standing or climbing. */
  bodyHeight: 0.26,
  /** Spheres along the climbing body: forward offset, height off the bark, radius. */
  spheres: [
    { forward: 0.02, height: 0.21, radius: 0.12 },
    { forward: 0.31, height: 0.21, radius: 0.09 },
    { forward: -0.2, height: 0.2, radius: 0.09 },
  ],

  grab: {
    /** The Climb button works this close to the bark, facing within `facing` (cosine). */
    buttonReach: 0.8,
    facing: 0.2,
    /** A jump catches the bark from here, and further out when moving fast. */
    airReach: 0.5,
    airReachPerSpeed: 0.06,
    minSpeed: 0.8,
    /** Seconds from ground or air to a settled grip. */
    fromGround: 0.6,
    fromAir: 0.42,
    /** Height of the hips above the ground after climbing on from standing. */
    startHeight: 0.52,
    /** Can't catch the same limb again for this long after letting go. */
    pause: 0.5,
  },
  leap: {
    /** Loading the hind legs before pushing off. */
    windUp: 0.15,
    out: 3.9,
    up: 3.2,
    /** Time to twist from facing the bark to facing the flight. */
    turn: 0.42,
  },
  drop: { out: 0.9, turn: 0.3 },
  /** Backing down this close to the ground steps off. */
  stepOff: { height: 0.36, seconds: 0.5, distance: 0.5, headFirst: { height: 0.52, seconds: 0.55, distance: 0.5 } },
} as const;
