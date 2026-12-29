/** Vine swinging feel. Distances in metres, times in seconds. */
export const swingingConfig = {
  gravity: 9.81,
  /** Paws reach this far for a vine. */
  reach: 0.72,
  /**
   * It goes for a vine this long ahead that the path passes this close to, unless the stick
   * points further than `away` from it or a dive is held. `turn` is how fast a jump bends to it.
   */
  seek: { seconds: 1.5, miss: 2.1, away: 0.95, turn: 1.5 },
  /** Paws go out for the vine this long before it arrives. */
  stretch: 0.3,
  /** With a vine nearer than this, the membranes stay folded. */
  soon: 0.45,
  /** From the middle of the body up the vine to the paws. */
  hands: 0.34,
  /** Below the paws the vine runs on past the belly for this far before it hangs loose. */
  past: 0.8,
  /** Nearest the paws go to the top of the vine and to its loose end. */
  fromTop: 1.1, fromEnd: 0.12,
  /** Caught faster than this the paws slide, which burns the rest off at this rate, or he would go over the top. */
  burn: { above: 11, rate: 12 },
  /** The vine runs through the paws as they close, soaking up a hard catch. */
  slip: 0.14,
  /** Pushing the stick, and the swing angle where it stops helping. */
  pump: { force: 3.4, fadeFrom: 0.85, fadeTo: 1.2 },
  drag: { still: 0.035, perSpeed: 0.008 },
  /** Climbing up and sliding down the vine. */
  climb: { up: 0.7, down: 1.3, rate: 6 },
  /** How fast it turns to face the stick, and how long a pull back turns it round. */
  turn: { rate: 2.6, behind: 0.9 },
  follow: 16,
  /** Body turn on the vine never goes faster than this, in radians a second. */
  fastestTurn: 9,
  /** Time to turn level again after letting go. */
  release: 0.4,
  /** Can't catch the same vine again for this long, nor until it has been this far from it. */
  pause: 0.8, leave: 1.6,
  substeps: 4,
} as const;
