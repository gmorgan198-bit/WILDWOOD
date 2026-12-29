/** The land beyond the first wood. It is worked out from each place alone, so it is the same every time. Distances in metres. */
export const worldConfig = {
  /** The world is made and put away in squares this wide. The first wood is four by four of them. */
  piece: 40,
  /** Most time spent on making new ones in each frame, in milliseconds. */
  budget: 2,
  /** The same at top speed, when land is needed twice as fast. It rises between these two speeds. */
  rush: { budget: 4, speeds: [8, 14] },
  /** Seconds of travel that it looks ahead. */
  ahead: 1.2,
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
  /** Other kinds of wood begin this far from the start, and are all there is this far out. */
  woods: { begin: 95, full: 150, /** How much thicker the haze is in the hollows. */ mist: 0.4 },
  /** Rings of great branching trees with vines. One is looked for in every square this wide, on ground as level as can be found. */
  stands: {
    cell: 90, tries: 14, from: 105, trees: [4, 6],
    /** From one tree to the next, the most its foot may be higher, and how far other trees keep from the ring. */
    apart: 12.4, uneven: 2.6, clear: 6,
    radius: [0.72, 0.92], height: [24.5, 27.5],
  },
  /** One is tried for in every square this wide. */
  giants: { cell: 11, gap: 7 },
  slender: { cell: 8, share: 0.85 },
  /** Closer together, where larches grow. */
  larches: { cell: 6.2, share: 0.85 },
  rocks: { cell: 13, share: 0.75, boulders: 0.2 },
  /** Among the stones. */
  stones: { cell: 7.5, share: 0.85, boulders: 0.6 },
  logs: { cell: 26, share: 0.7, radius: [0.35, 0.65], length: [4.5, 8] },
} as const;
