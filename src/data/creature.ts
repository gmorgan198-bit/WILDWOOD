/** Protagonist appearance and animation. Gameplay code must not depend on this. */
export const creatureConfig = {
  modelUrl: 'assets/creature.glb',

  /** Ground speed each gait clip was made for, printed by art/creature/build.py. */
  gaits: {
    walk: { speed: 0.711 },
    jog: { speed: 1.977 },
    sprint: { speed: 4.88 },
  },
  /** Speeds between which one gait blends into the next. */
  gaitBlend: { idleToWalk: [0.04, 0.32], walkToJog: [0.95, 1.6], jogToSprint: [2.8, 3.9] },
  /** How fast clip weights move to their targets, per second. */
  blendRate: { ground: 11, air: 13 },

  /** Radians unless noted. */
  lean: { perTurnRate: 0.045, max: 0.3, perAcceleration: 0.012, maxPitch: 0.14 },
  spineTurn: { perTurnRate: 0.045, max: 0.2 },
  look: { perTurnRate: 0.16, max: 0.75 },
  tail: { swing: 0.026, maxSwing: 0.15, lift: 0.022, stiffness: 95, damping: 12 },
  /** Metres of crouch per m/s of landing impact. */
  landing: { depthPerSpeed: 0.0135, maxDepth: 0.1, stiffness: 210, damping: 20 },
  /** Share of the flight angle the body follows. */
  arc: { rising: 0.42, falling: 0.24 },
  blink: { everySeconds: [2.2, 6], closedRadians: 1.28, seconds: 0.17 },

  membrane: {
    /** 0 folded, 1 fully spread. Gliding will use 1. */
    spread: { ground: 0, rise: 0.4, fall: 0.62 },
    rate: 9,
    translucency: 0.45,
    colours: { bark: 0x5d5044, umber: 0x382e28, russet: 0xc4683a, vein: 0x7a3520, amber: 0xb8772a },
  },
} as const;
