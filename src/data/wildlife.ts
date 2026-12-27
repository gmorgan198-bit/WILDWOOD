/** The animals of the wood. Distances in metres, times in seconds, colours as sRGB hex. */
export const wildlifeConfig = {
  /** At dusk, those at least this far off fade away, at this share of their size a second. */
  bedtime: { away: 9, fade: 0.6 },
  /**
   * Each kind lives round the creature: any left further behind than `far` turns up again between
   * the two distances in `arrive`. That keeps the wood lively without filling all of it.
   */
  birds: {
    count: 18, far: 27, arrive: [9, 19], territory: 8, spots: 14, size: 1.55,
    speed: 5.2, wingbeats: 13,
    /** How near the creature may come, creeping and at a sprint. */
    shy: [1.3, 4.6],
    /** Stays put this long between flights when nothing disturbs it. */
    rest: [6, 22],
    /** Back, breast and head. */
    coats: [
      [0x4d4031, 0xa8542a, 0x4d4031], [0x4a4d38, 0xa39a5c, 0x23262a], [0x4b3d2e, 0x9a8a70, 0x4b3d2e], [0x47545c, 0xa8816a, 0x4a5a66],
    ],
  },
  squirrels: {
    count: 7, far: 26, arrive: [8, 19], apart: 6, range: 4.5, size: 1.3,
    speed: { ground: 2.7, trunk: 2.3 },
    shy: [2.2, 5.5], refuge: [3.5, 7.5], calm: 7,
    coats: [[0x8a4a26, 0xc4b498, 0x8a4a26], [0x79502f, 0xbcae94, 0x6f4728], [0x91552f, 0xc4b498, 0x7d4524]],
  },
  butterflies: {
    count: 20, far: 16, arrive: [4, 12], wander: 3, speed: 1.3, size: 1.9,
    /** Wing, wing edge and body. */
    coats: [[0xcf7430, 0x33241a, 0x2b2420], [0xd9d0b4, 0x7d745f, 0x3a342c], [0x86a5c6, 0x3f4a56, 0x2e3034], [0xd0bd5e, 0x7a6c38, 0x35301f]],
  },
  dragonflies: {
    count: 12, far: 26, arrive: [0, 22], height: [0.25, 1], speed: 5, hover: [0.6, 2.6], size: 1.7,
    coats: [[0x2d6470, 0x18262b, 0x2f7480], [0x3d6238, 0x1c2318, 0x4b7642], [0x8a3b28, 0x2b1713, 0x96452f]],
  },
  soaring: { flocks: 3, each: 5, radius: [16, 34], height: [37, 43], speed: 7, size: 1, coat: [0x20242a, 0x20242a, 0x20242a] },
} as const;

export type Coat = readonly [number, number, number];
