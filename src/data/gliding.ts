/** Gliding feel. Distances in metres, times in seconds, angles in radians. */
export const glidingConfig = {
  /** Lighter than a jump's gravity, which is raised to feel snappy. This is the real figure. */
  gravity: 9.81,
  /**
   * Air force per (m/s) squared, and how lift and drag grow with the angle the
   * membranes meet the air at. Lift peaks at 45 degrees, as it does on a short, wide wing.
   */
  air: { force: 0.3, lift: 1.35, drag: 0.055, dragRise: 1 },
  /** That angle with the stick pushed forward, let go and pulled back, and in a dive. */
  attack: { forward: 0.28, rest: 0.52, back: 0.92, dive: 0.09, land: 0.9, rate: 4.5, fastest: 2.4,
    /** Too slow to fly flat, it holds the resting angle until this speed builds. */
    settle: [4, 7] },
  /** Limbs drawn in for a dive leave this share of the membrane open. */
  diveArea: 0.4,
  bank: { most: 0.85, rate: 4, fastest: 3 },
  /** The tail pushes sideways as a rudder, and drags a little for it. */
  tail: { side: 0.3, drag: 0.12, rate: 7 },
  open: {
    /** Seconds from folded to full, and back. */
    seconds: 0.32, fold: 0.14,
    /** Opens by itself only when at least this high, this long from landing and going somewhere. */
    height: 2.1, landingIn: 0.42, push: 0.3, speed: 3,
    /** Above water no further down than this it plunges in instead, unless opened by hand. */
    plunge: 5,
    /** Still rising faster than this, it waits. */
    rising: 2.2,
    /** Opened with the Jump button, it only needs this much, which is still more than a jump from the ground. */
    byHand: 1.7,
  },
  land: {
    /** Pitches up to brake this long before touching something, and folds just before the ground. */
    from: 0.6, full: 0.26, fold: 0.1, lift: 6, drop: 1.6,
  },
  /** Turning the body to match the flight, per second. */
  follow: 9,
  /** And never faster than this, in radians a second. */
  fastestTurn: 7,
  /** Losing this much speed in one step is a crash: folds up for a moment. */
  crash: { speed: 2.5, pause: 0.7 },
  /**
   * A gentle pull towards a branch or vine already being flown at. Never adds speed,
   * only bends the path, by at most `force` m/s squared.
   */
  guide: { ahead: 7, angle: 0.42, gain: 3, force: 6, vineForce: 9, against: -0.35 },
  topSpeed: 17,
} as const;
