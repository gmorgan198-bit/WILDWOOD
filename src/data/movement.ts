/** Movement feel. Distances in metres, times in seconds, angles in radians. */
export const movementConfig = {
  speed: { walk: 0.5, jog: 1.55, sprint: 5.2, charge: 8.6, bolt: 16 },
  /**
   * A held sprint builds from `sprint` to `charge` speed. Seconds to get there on a
   * straight line, and to lose it again. Turns sharper than `straight` spend it.
   */
  charge: { build: 1.5, fade: 0.7, straight: 0.5 },
  /** Then, kept up in the open, from `charge` to `bolt`, his top speed. */
  bolt: { build: 3, fade: 0.9 },
  /** Stick deflection where walking turns into jogging. */
  jogThreshold: 0.7,

  /** Speed closes on its target at `rate` per second, never faster than `max`. */
  accelerate: { rate: 3.6, max: 8 },
  brake: { rate: 5.5, max: 12 },
  /** Letting go of the stick: a longer, momentum-keeping stop. */
  coast: { rate: 3.4, max: 6.5, bolting: 11 },

  turn: { slow: 8, fast: 3.1, charging: 2.3, bolting: 1.9, response: 8, acceleration: 55 },

  /** Uphill slows, downhill helps a little. */
  slope: { maxAngle: 0.8, uphillPenalty: 0.55, downhillBonus: 0.15 },

  jump: {
    height: 1.2,
    /**
     * Time spent loading and driving off the hind legs before leaving the ground.
     * Real cats take about 0.15 s. At a run it is the last stride's push, so less.
     */
    anticipation: { standing: 0.15, running: 0.09 },
    /** Pouncing with the stick pushed carries at least this much forward speed. */
    pounceSpeed: 3.1,
    /** Extra forward drive when already moving. */
    pounceBoost: 0.5,
    riseGravity: 14,
    fallGravity: 17,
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
    recovery: 0.34,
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
  /** The edge of the world. */
  worldRadius: 500,
} as const;
