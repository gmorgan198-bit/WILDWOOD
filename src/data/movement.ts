/** Movement feel. Distances in metres, times in seconds, angles in radians. */
export const movementConfig = {
  speed: { walk: 0.8, jog: 2.3, sprint: 5.8 },
  /** Stick deflection where walking turns into jogging. */
  jogThreshold: 0.55,

  /** Speed closes on its target at `rate` per second, never faster than `max`. */
  accelerate: { rate: 5.5, max: 11 },
  brake: { rate: 7, max: 15 },
  /** Letting go of the stick: a longer, momentum-keeping stop. */
  coast: { rate: 4.5, max: 9 },

  turn: { slow: 11, fast: 4.4, response: 10, acceleration: 90 },

  /** Uphill slows, downhill helps a little. */
  slope: { maxAngle: 0.8, uphillPenalty: 0.55, downhillBonus: 0.15 },

  jump: {
    height: 1.25,
    /** The visible crouch before take-off. Short enough to feel instant. */
    anticipation: 0.055,
    riseGravity: 15,
    fallGravity: 21,
    /** Gravity multiplier once the button is let go on the way up. */
    cutGravity: 2.6,
    coyoteTime: 0.1,
    bufferTime: 0.13,
    terminalSpeed: 16,
  },
  air: { acceleration: 9, turn: 3.2 },

  landing: {
    /** Impact speed that counts as a hard landing and costs some momentum. */
    hardImpact: 6.8,
    hardSpeedKept: 0.7,
    recovery: 0.22,
  },

  body: {
    /** Spheres along the body: forward offset, height, radius. */
    spheres: [
      { forward: 0, height: 0.27, radius: 0.17 },
      { forward: 0.28, height: 0.33, radius: 0.08 },
      { forward: -0.17, height: 0.28, radius: 0.09 },
    ],
    groundProbeRadius: 0.13,
    groundProbeHeight: 0.45,
    /** Stays attached to ground that drops away by up to this much. */
    snapDistance: 0.13,
  },
  worldRadius: 60,
} as const;
