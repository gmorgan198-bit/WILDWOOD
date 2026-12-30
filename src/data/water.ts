/** How water looks. Distances in metres, colours as linear light. */
export const waterLook = {
  /** Light lost per metre of water, for red, green and blue: red goes first. */
  absorb: [0.72, 0.34, 0.44],
  /** The colour deep water takes on, and how quickly it hides what is in it. */
  scatter: [0.034, 0.052, 0.041],
  murk: 0.5,
  /** The view with the camera under water. */
  under: { fog: 0x344f45, density: 0.17 },
  /** Lakes are clearer, and darken by this much for each metre further down. */
  lake: { fog: 0x2f5a55, density: 0.12, dim: 0.075 },
  /** Past the first number of metres, each further one takes away only this much light, so a deep bed can still be made out. */
  deep: [2.7, 0.06],
  /** Soft light from all round that shows deep things to an eye under water. */
  glow: [0.08, 0.46, 0.38],
  /** Metres covered by one repeat of the two ripple patterns, and how strong each is. */
  normals: { scales: [2.6, 1.1], strength: [0.16, 0.12], flowSeconds: 1.6 },
  /** Metres either side of the surface that the camera never rests in. */
  cameraGap: 0.09,
  /** Sunbeams seen under water in a lake: how far round the eye, how long and wide, and how they weaken with each metre down. */
  beams: { count: 70, spread: 13, length: 12, width: 0.9, strength: 0.16, fade: 0.09 },
  caustics: { scale: 1.7, strength: 0.85, deepest: 2.6 },
  /** Side of each face of the two reflection pictures, in pixels. */
  reflection: 128,
  /** Places the reflections are taken from: x, z. */
  probes: [[21, -26.8], [-9, -26]],
  ripples: { count: 8, speed: 0.75, seconds: 3.2 },
  particles: 360,
  leaves: 40,
  motes: 70,
  wet: {
    /** How much darker and smoother soaked fur is. */
    darken: 0.5, roughness: 0.34,
    /** Seconds to dry off, and drips a second when soaked. */
    drySeconds: 28, drips: 26,
  },
  /** Effects further away than this are not updated. */
  range: 45,
} as const;
