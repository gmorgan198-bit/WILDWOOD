/** What drifts in the air of the wood. Distances in metres, colours as linear light. */
export const driftConfig = {
  leaves: {
    count: 1000,
    /** Side of the square round the eye that they fall in. */
    around: 32,
    /** Height each starts from, how fast it falls, and seconds it lies before going. */
    from: [8, 19], fall: [0.65, 1.15], lie: 6,
    size: [0.06, 0.125],
    colours: [[0.2, 0.09, 0.025], [0.26, 0.15, 0.035], [0.13, 0.055, 0.022], [0.15, 0.15, 0.035], [0.22, 0.19, 0.05]],
  },
  /** Pollen glows in the sun, dust is finer, and fireflies keep to the shade. `around` is width and height. */
  dust: { count: 2600, around: [11, 6], size: [0.003, 0.0065], colour: [1, 0.93, 0.78], strength: 0.9 },
  pollen: { count: 1300, around: [17, 8], size: [0.009, 0.018], colour: [1, 0.76, 0.3], strength: 0.85 },
  /** All that come out at night. `daylight.ts` says how many are out and how bright, by the hour. */
  fireflies: { count: 260, around: [30, 1.5], size: [0.05, 0.075], colour: [0.75, 1, 0.22], strength: 1 },
} as const;
