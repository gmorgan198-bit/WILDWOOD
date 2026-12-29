/** The land beyond the first wood. It is worked out from each place alone, so it is the same every time. Distances in metres. */
export const worldConfig = {
  /** The world is made and put away in squares this wide. The first wood is four by four of them. */
  piece: 40,
  /** Most time spent on making new ones in each frame, in milliseconds. */
  budget: 2,
  /** How near each part of a square is made, and how much further off it is before it is put away. */
  reach: {
    /** What can be stood on, run into and climbed. Everything within `sure` is always there. */
    solid: 46, sure: 9,
    /** Ground, trunks, crowns, rocks and logs, as far as the haze lets them be seen. */
    land: 98,
    /** Beyond what the setting draws of plants. */
    plants: 6,
    keep: 14,
  },
  /** The pictures of the ground follow the creature in steps this long, once it is this far from their middle. */
  maps: { step: 20, slack: 14 },
  /** The first wood ends here. Its great trees stand a little further out than everything else in it. */
  home: { giants: 72, rest: 60 },
  /** Broad hills, which begin beyond the first wood and are full height this much further on. */
  hills: { begin: 80, full: 150, broad: 6, short: 2.6 },
  /** One is tried for in every square this wide. */
  giants: { cell: 11, gap: 7 },
  slender: { cell: 8, share: 0.85 },
  rocks: { cell: 13, share: 0.75, boulders: 0.2 },
  logs: { cell: 26, share: 0.7, radius: [0.35, 0.65], length: [4.5, 8] },
} as const;
