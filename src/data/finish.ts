/** The last work done on the whole picture, on the settings that ask for it. Distances in metres. */
export const finishConfig = {
  /** Soft shade where surfaces meet. `tint` is how fast each of red, green and blue darkens. */
  shade: { scale: 0.5, looks: 14, reach: [0.05, 0.9], far: 34, strength: 1.5, tint: [0.88, 1, 1.18] },
  /** Sunlight hanging in the air. Its colour and strength follow the time of day. */
  air: { scale: 0.34, steps: 26, far: 42 },
  /** Only the brightest light spills over, and only a little. */
  glow: { from: [1, 3.2], strength: 0.16, colour: [1, 0.88, 0.68] },
  vignette: 0.32,
} as const;
