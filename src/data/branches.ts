/** Feel on branches. Distances in metres, times in seconds, angles in radians. */
export const branchConfig = {
  speed: {
    walk: 0.5, jog: 1.55, run: 3.6,
    crawl: 0.36, crawlFast: 0.6,
  },
  /**
   * Fastest safe speed by branch thickness: [radius, speed]. Balancing on the thin
   * end, walking in the middle, running on the thick.
   */
  safeSpeed: [[0.06, 0.3], [0.075, 0.42], [0.095, 1.0], [0.115, 1.9], [0.145, 3.6]],
  /** Below the first radius it balances fully, above the second not at all. */
  narrow: [0.072, 0.098],
  accelerate: { rate: 3.6, max: 5.5 },
  brake: { rate: 7, max: 9 },
  /** Slowing for a thinner stretch, an end or something in the way, in m/s squared. */
  slowEarly: 5,
  /** Reversing: slows to this before turning round. */
  turn: { below: 0.35, seconds: 0.78, crouched: 0.95 },
  /** Share of the stick that must point along the branch to walk, and to turn round. */
  along: { walk: 0.3, turn: 0.5 },

  /** From the middle of the body to the hind paws, which it pivots on. */
  hindPaws: 0.17,
  /** Nearest the middle of the body goes to the trunk, facing away from and towards it. */
  fromTrunk: { away: 0.3, towards: 0.45 },
  /** And to the last climbable bit of the tip. */
  fromTip: { away: 0.14, towards: 0.02 },
  /** Spheres that must stay clear of other limbs: forward offset, height, radius. */
  front: { forward: 0.3, height: 0.24, radius: 0.08 },
  look: 1.2,

  /** Getting on from a trunk. Angles are round the trunk from the body to the branch. */
  mount: {
    steer: 0.35,
    side: { from: 0.55, to: 2, above: 0.5, below: 0.35 },
    down: { within: 0.6, from: 0.2, to: 0.72 },
    pullUp: 0.95, stepDown: 0.7,
    /** The middle of the body must stay this far from all bark on the way. */
    clear: 0.09,
  },
  /** Holding the stick at the trunk this long climbs onto it, this high above the branch. */
  toTrunk: { hold: 0.12, rise: 0.26 },

  jump: {
    windUp: { still: 0.15, running: 0.09 },
    /** Least forward speed, and the drive added to a run. */
    speed: 3.1, boost: 0.5, up: 5.8,
    turn: 0.34,
  },
  /**
   * Help with a jump that is already nearly right: how far it may bend, and how much
   * slower or faster than usual it may go. Outside this there is no help at all.
   */
  aim: { angle: 0.3, angleStill: 0.22, slowest: 0.55, fastest: 1.3, leastSpeed: 1.2, thinnest: 0.05, clear: 0.02 },
  land: {
    /** How far to the side of the bark, and how far below the top, a landing still holds. */
    beside: 0.15, below: 0.32,
    seconds: 0.3, scrabble: 0.3, speedKept: 0.8,
    /** The middle of the body stays this far out of the bark. */
    clear: 0.06,
    /** Deepest the body sinks as the legs take the landing. */
    sink: 0.08,
  },
  drop: { seconds: 0.36, out: 0.8, down: 1.6 },
  /** Can't land on the same branch again for this long after dropping off it, or leaping. */
  pause: { drop: 0.6, leap: 0.2 },
} as const;
