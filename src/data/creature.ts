/** Protagonist appearance and animation. Gameplay code must not depend on this. */
export const creatureConfig = {
  modelUrl: 'assets/creature.glb',

  /** Ground speed each gait clip was made for, printed by art/creature/build.py. */
  gaits: {
    walk: { speed: 0.469 },
    jog: { speed: 1.45 },
    sprint: { speed: 4.805 },
    charge: { speed: 8.727 },
  },
  /** Speeds between which one gait blends into the next. */
  gaitBlend: { idleToWalk: [0.03, 0.22], walkToJog: [0.55, 1.05], jogToSprint: [2.0, 3.6], sprintToCharge: [5.4, 8.2] },
  /**
   * Climbing clips: bark covered by one cycle in metres, and when each paw holds.
   * Printed by build.py and set in motion.py; the two must agree.
   */
  climb: {
    cycle: { climb: 0.386, climbDown: 0.321, side: 0.157, scramble: 0.692 },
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
      /** So does one whose limb falls this far short of its hold. */
      short: 0.006,
      settle: 13,
    },
  },
  /** How fast clip weights move to their targets, per second. */
  blendRate: { ground: 9, launch: 34, air: 20 },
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
    /** 0 folded, 1 fully spread. Gliding will use 1. */
    spread: { ground: 0, rise: 0.4, fall: 0.62 },
    /** Folds away faster than it opens. */
    rate: { open: 9, fold: 24 },
    translucency: 0.45,
    colours: { bark: 0x5d5044, umber: 0x382e28, russet: 0xc4683a, vein: 0x7a3520, amber: 0xb8772a },
  },
} as const;
