import modelUrl from '../assets/creature.glb?url';

/** Protagonist appearance and animation. Gameplay code must not depend on this. */
export const creatureConfig = {
  /** Its built name changes with its contents, so new code never meets an old model kept by the browser. */
  modelUrl,

  /** Ground speed each gait clip was made for, printed by art/creature/build.py. */
  gaits: {
    walk: { speed: 0.469 },
    jog: { speed: 1.45 },
    sprint: { speed: 4.805 },
    charge: { speed: 8.727 },
    bolt: { speed: 16 },
  },
  /** Speeds between which one gait blends into the next. */
  gaitBlend: { idleToWalk: [0.03, 0.22], walkToJog: [0.55, 1.05], jogToSprint: [2.0, 3.6], sprintToCharge: [5.4, 8.2], chargeToBolt: [9.4, 15.2] },
  /**
   * Climbing clips: bark covered by one cycle in metres, and when each paw holds.
   * Printed by build.py and set in motion.py; the two must agree.
   */
  climb: {
    cycle: { climb: 0.386, climbDown: 0.321, side: 0.271, scramble: 0.692 },
    /** Never fewer cycles a second than this while moving; short steps instead. */
    slowest: 0.6,
    steps: { duty: 0.7, hind: [0, 0.5], fore: [0.25, 0.75] },
    bounds: { duty: 0.52, hind: [0, 0.07], fore: [0.46, 0.55] },
    /** Forward speeds between which climbing becomes a scramble. */
    toScramble: [0.65, 1.15],
    blendRate: 14,
    leaveSeconds: 0.25,
    grip: {
      /** Progress through a grab when the fore and hind paws take hold. */
      grabFore: 0.56, grabHind: 0.84,
      /** Progress through stepping off when the forepaws let go. */
      stepOff: 0.22,
      /** A resting paw this far out of place takes a small step. */
      restless: 0.075, stepSeconds: 0.26, stepLift: 0.03,
      /** A holding paw stretched further than this lets go. */
      stretch: 0.075,
      /** In a planned move, one whose limb falls this far short lets go early. */
      freedAt: 0.02,
      /** So does one whose limb falls this far short of its hold. */
      short: 0.006,
      settle: 13,
    },
  },
  /**
   * On branches. The gaits are the ground ones plus two of their own. Each entry gives
   * the clip's speed, and when each paw holds, as set in motion.py.
   */
  branch: {
    gaits: {
      walk: { speed: 0.469, duty: 0.64, hind: [0, 0.5], fore: [0.2, 0.7] },
      jog: { speed: 1.45, duty: 0.42, hind: [0, 0.5], fore: [0.49, 0.99] },
      sprint: { speed: 4.805, duty: 0.165, hind: [0, 0.08], fore: [0.45, 0.56] },
      balance: { speed: 0.232, duty: 0.76, hind: [0, 0.5], fore: [0.24, 0.74] },
      crawl: { speed: 0.291, duty: 0.74, hind: [0, 0.5], fore: [0.24, 0.74] },
    },
    /** Bark covered by one cycle of the head-first clip, and its share of paws down. */
    descend: { cycle: 0.316, duty: 0.76 },
    blendRate: 10,
    /** Paws are locked to the bark once one gait has this much of the say. */
    lockShare: 0.8,
    /** Resting pads from the middle of the soles: outwards and forwards. */
    stand: { fore: [0.07, 0.189], hind: [0.076, -0.164], narrow: 0.034 },
    cling: { fore: [0.124, 0.24], hind: [0.128, -0.146] },
    /** Seconds a landing has to last to need the extra bound. */
    scrambleOver: 0.42,
    /**
     * When each paw steps during a planned move: from, to, and the moment whose body
     * position it steps towards. The right paw follows the left by `lag`: fore, then hind.
     */
    steps: {
      flip: { lag: [0.24, -0.24], lift: 0.045, fore: [[0.02, 0.26, 0.5], [0.5, 0.74, 1]], hind: [[0.27, 0.5, 0.55], [0.74, 0.97, 1]] },
      turn: { lag: [0.05, 0.22], lift: 0.05, fore: [[0.12, 0.84, 1]], hind: [[0.27, 0.48, 1]] },
      pullUp: { lag: [0.09, 0.12], lift: 0.05, fore: [[0.05, 0.4, 0.62], [0.62, 0.84, 1]], hind: [[0.36, 0.76, 1]] },
      stepDown: { lag: [0.1, 0.1], lift: 0.04, fore: [[0.42, 0.76, 1]], hind: [[0.1, 0.5, 1]] },
      settle: { lag: [0.07, 0.07], lift: 0.01, fore: [[0, 0.34, 1]], hind: [[0.08, 0.6, 1]] },
      /** A landing that has to scramble along: one bound on the way. */
      scramble: { lag: [0.05, 0.05], lift: 0.03, fore: [[0, 0.24, 0.32], [0.34, 0.76, 1]], hind: [[0.14, 0.44, 0.54], [0.56, 0.94, 1]] },
      /** Hands go out along the underside first, then the hind paws leave the trunk. */
      reachUnder: { lag: [0.1, 0.12], lift: 0.05, fore: [[0.04, 0.36, 0.6], [0.5, 0.78, 1]], hind: [[0.3, 0.54, 0.75], [0.68, 0.88, 1]] },
      /** Round the branch: two holds each on the way. */
      swingUnder: { lag: [0.06, 0.06], lift: 0.04, fore: [[0.05, 0.3, 0.5], [0.47, 0.73, 1]], hind: [[0.16, 0.43, 0.58], [0.66, 0.93, 1]] },
      swingUp: { lag: [0.06, 0.06], lift: 0.04, fore: [[0.05, 0.3, 0.5], [0.47, 0.73, 1]], hind: [[0.16, 0.43, 0.58], [0.66, 0.93, 1]] },
      dropOff: { lag: [0, 0], lift: 0, fore: [], hind: [] },
    },
    /** Progress through dropping off when the paws let go. */
    dropOff: { fore: 0.5, hind: 0.14 },
  },
  tailGuard: { clear: 0.032, rate: 18, fastest: 2, outward: 1.5 },
  /** How fast clip weights move to their targets, per second. */
  blendRate: { ground: 9, launch: 34, air: 20, glide: 11 },
  /** Speed that swings the legs right through, and how fast they follow. */
  swing: {
    kickSpeed: 2.4, kickRate: 5,
    /** The belly hangs this far clear of the vine. */
    clear: 0.12,
    closeSeconds: 0.14,
    /** Climbing the vine: how far a paw is left behind before it moves, and that move. */
    regrip: 0.06, stepSeconds: 0.12, stepLift: 0.04,
  },
  /** Limbs warp the membranes in a bank, and the tail leans over to steer. */
  glide: { warp: 0.16, tailSide: 0.13, tailLift: 0.05, fork: 0.42 },
  /**
   * In water the clips beat the tail, and it leans over to steer. At the surface they also
   * roll it on edge by `roll` at the tip, which is TAIL_ROLL in art/creature/motion.py.
   */
  swim: { blendRate: 8, steer: 0.045, lift: 0.05, fork: 0.42, roll: 1.29 },
  /** Gallop phase where the forepaws touch down, so running landings flow on. */
  landingStride: 0.45,

  /** Radians unless noted. */
  lean: { perTurnRate: 0.07, max: 0.32, perAcceleration: 0.015, maxPitch: 0.14 },
  spineTurn: { perTurnRate: 0.045, max: 0.2 },
  look: { perTurnRate: 0.16, max: 0.75 },
  tail: { swing: 0.026, maxSwing: 0.15, lift: 0.022, stiffness: 95, damping: 12 },
  /** Metres of crouch per m/s of landing impact. */
  landing: { depthPerSpeed: 0.0095, maxDepth: 0.075, stiffness: 130, damping: 17, ride: 0.01, rideRate: 20 },
  /** Share of the flight angle the body follows. */
  arc: { rising: 0.42, falling: 0.4 },
  blink: { everySeconds: [2.2, 6], closedRadians: 1.28, seconds: 0.17 },

  membrane: {
    /** 0 folded, 1 fully spread, which is gliding. */
    spread: { ground: 0, rise: 0.4, fall: 0.62, swing: 0.14 },
    /** Folds away faster than it opens. */
    rate: { open: 9, fold: 24 },
    /** Hollow of the skin: at rest, per body weight of lift, and when braking. */
    hollow: { still: 0.02, perLoad: 0.032, braking: 0.045 },
    translucency: 0.45,
    colours: { bark: 0x5d5044, umber: 0x382e28, russet: 0xc4683a, vein: 0x7a3520, amber: 0xb8772a },
  },
} as const;
