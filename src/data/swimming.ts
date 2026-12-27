/** Swimming feel. Distances in metres, times in seconds, angles in radians. */
export const swimmingConfig = {
  gravity: 9.81,
  /** Floats free once the water is this deep over the soles, and stands again when it is this shallow. */
  enter: 0.42, stand: 0.35,
  /** Wading: from this deep it slows, down to this share of its speed. */
  wade: { from: 0.06, slowest: 0.5 },
  /** The body as three balls, for how much of it is under water: forward, up, radius. */
  body: [
    { forward: 0, up: 0, radius: 0.16 },
    { forward: 0.26, up: 0.03, radius: 0.1 },
    { forward: -0.22, up: 0, radius: 0.12 },
  ],
  /** Lift when wholly under, in body weights: floating with full lungs, and holding itself under. */
  buoyancy: { floating: 1.5, under: 1.015 },
  /** Slowing per m/s, and per (m/s) squared, relative to the water around it. */
  drag: {
    along: [0.45, 0.75], across: [2.6, 1.6], upright: [3.2, 1.2],
    /** Making waves at the surface costs this much more, per (m/s) squared. */
    surface: 1.1,
  },
  /** Paddling and swimming push, metres a second squared. Sprint is the larger. */
  thrust: { paddle: [3.4, 7.4], swim: [4.8, 12], vertical: 8 },
  turn: { surface: 2.6, under: 2.9, response: 5, acceleration: 14 },
  /**
   * Tail beats a second, resting to flat out: slow sweeps at the surface, quicker beats
   * under water, always fast enough that the wave down the body outruns the water.
   * The tail pushes as it sweeps through the middle, twice a beat, and not at the ends.
   * `lag` is where in the beat that is, from WAVE_LENGTH in art/creature/motion.py.
   * Under water the downward beat is the stronger by `down`. None of it changes top speed.
   */
  stroke: { surface: [0.45, 1.35], under: [0.7, 2.3], pulse: 0.3, lag: 2.27, down: 0.12 },
  pitch: { surface: 0.1, most: 1.05, rate: 5 },
  roll: { perTurn: 0.16, most: 0.5, rate: 5 },
  /** Leaping out: speed upwards, and at least this much forwards. */
  leap: { up: 4, forward: 2.3, pause: 0.25 },
  /** Coming up faster than this, it breaks clear of the surface. */
  breach: 2.4,
  /** The middle of the body stays this far off the bottom. */
  clear: 0.25,
  /** Turning to the swimming position after going in. */
  settle: 7,
} as const;
