/** Hanging under branches. Distances in metres, times in seconds, angles in radians. */
export const underConfig = {
  /** Along the underside, steadily and with Sprint, and backing up where there is no room to turn. */
  speed: { climb: 0.5, scramble: 1.25, back: 0.35 },
  /** Of the middle of the body, going round the branch. */
  round: 0.42,
  accelerate: { rate: 5, max: 5 },
  stop: { rate: 11, max: 9 },
  /** Slowing for an end or something in the way, in m/s squared. */
  slowEarly: 2.5,
  /** Share of the stick that must point along the branch to move, or to turn round, or across it to go round. */
  share: { along: 0.3, turn: 0.5, round: 0.6 },
  /** This far round from straight below, still pushing, it goes on up and over. */
  over: 1.7,
  turn: 0.9,

  /** Nearest the middle of the body goes to the trunk, facing away from and towards it, and to the tip. */
  fromTrunk: { away: 0.34, towards: 0.46 },
  fromTip: { away: 0.2, towards: 0.08 },

  /** From the trunk: this nearly beneath the branch and this close, pushing up but at a standstill for this long. */
  reach: { within: 0.5, below: 0.85, push: 0.5, still: 0.03, hold: 0.12, seconds: 1.05, dip: 0.05, tries: [0, 0.1, 0.2, 0.35] },
  /** Round the branch between the top and the underside: a start and end, and the time for half a turn. */
  swing: { least: 0.4, half: 0.65 },
  /** Holding the stick at the trunk this long climbs onto it, this far below where it hung. */
  toTrunk: { hold: 0.12, drop: 0.3 },
  /** Letting go, and twisting feet-down. */
  drop: { down: 0.4, turn: 0.42 },
  /** Bodies may brush this far into another limb on the way. */
  brush: 0.03,

  /** How far the camera goes down to see under the branch, and how much lower it looks. */
  camera: { pitch: 0.5, lower: 0.16, rate: 5, comeRound: 1.5 },
} as const;
