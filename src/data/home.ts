/** Remembering where the creature was, and the lights that lead home. Distances in metres. */
export const homeConfig = {
  /** Seconds between notes of where it is. */
  every: 2,
  /** The lights come once it has rested this many seconds, this far from the start or more. */
  rest: 3, far: 70,
  /** They go this near the start, or after this many seconds of going another way. */
  near: 45, patience: 3,
  /** How fast they come and go. */
  rate: 1.6,
  lights: { count: 9, gap: 1.7, first: 1.6, drift: 0.8, sway: 0.7, high: [0.55, 1.25], size: 0.24, colour: [1, 0.4, 0.07], strength: 1.7 },
} as const;
