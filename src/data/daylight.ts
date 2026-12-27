import { SUN } from './forest';

/** Everything that light is made of at one time of day. Colours as linear light unless hex. */
export interface Look {
  haze: { colour: number; density: number; glow: readonly number[]; glowStrength: number };
  sky: { zenith: readonly number[]; trees: readonly number[]; disc: readonly number[]; stars: number };
  /** The sun or the moon, then what the sky and the earth give back. */
  light: { sun: number; strength: number; sky: number; earth: number; fill: number };
  /** Beams between the trees, and on the best setting the light in all of the air. */
  shafts: { strength: number; colour: readonly number[] };
  air: { strength: number; colour: readonly number[] };
  /** Glints on water, and how light foam, spray and deep water are. */
  water: { glint: readonly number[]; pale: readonly number[] };
  /** Pollen and dust, then the share of the fireflies that are out and how bright they are. */
  motes: { dust: readonly number[]; flies: number; fly: number };
  /** Share of the animals that are about. */
  awake: number;
}

export const looks = {
  dawn: {
    haze: { colour: 0x8a8490, density: 0.0245, glow: [1, 0.6, 0.34], glowStrength: 1 },
    sky: { zenith: [0.2, 0.32, 0.62], trees: [0.04, 0.06, 0.06], disc: [1, 0.68, 0.42], stars: 0 },
    light: { sun: 0xffb184, strength: 6.6, sky: 0xc4bfcc, earth: 0x5a4a3a, fill: 3 },
    shafts: { strength: 0.12, colour: [1, 0.66, 0.46] }, air: { strength: 0.007, colour: [1, 0.62, 0.42] },
    water: { glint: [1, 0.72, 0.5], pale: [0.75, 0.72, 0.78] },
    motes: { dust: [1, 0.85, 0.8], flies: 0.27, fly: 0.75 }, awake: 1,
  },
  /** The look approved before there was a clock. The game starts here. */
  morning: {
    haze: { colour: 0x4d7688, density: 0.0195, glow: [1, 0.76, 0.4], glowStrength: 0.62 },
    sky: { zenith: [0.13, 0.4, 0.88], trees: [0.035, 0.07, 0.045], disc: [1, 0.86, 0.6], stars: 0 },
    light: { sun: 0xffd694, strength: 7, sky: 0xaecbd6, earth: 0x6b552a, fill: 2.35 },
    shafts: { strength: 0.11, colour: [1, 0.82, 0.5] }, air: { strength: 0.005, colour: [1, 0.76, 0.42] },
    water: { glint: [1, 0.86, 0.68], pale: [1, 1, 1] },
    motes: { dust: [1, 1, 1], flies: 0.27, fly: 0.75 }, awake: 1,
  },
  midday: {
    haze: { colour: 0x6d93a8, density: 0.0165, glow: [1, 0.94, 0.76], glowStrength: 0.35 },
    sky: { zenith: [0.14, 0.42, 0.95], trees: [0.04, 0.085, 0.045], disc: [1, 0.95, 0.82], stars: 0 },
    light: { sun: 0xfff1d6, strength: 7.6, sky: 0xbcd6e2, earth: 0x6b6236, fill: 2.9 },
    shafts: { strength: 0.085, colour: [1, 0.94, 0.78] }, air: { strength: 0.004, colour: [1, 0.92, 0.72] },
    water: { glint: [1, 0.95, 0.86], pale: [1.15, 1.15, 1.15] },
    motes: { dust: [1, 1, 1], flies: 0, fly: 0.75 }, awake: 1,
  },
  dusk: {
    haze: { colour: 0x6e564e, density: 0.021, glow: [1, 0.42, 0.12], glowStrength: 1.25 },
    sky: { zenith: [0.16, 0.18, 0.42], trees: [0.035, 0.035, 0.045], disc: [1, 0.5, 0.2], stars: 0 },
    light: { sun: 0xff8f4a, strength: 7, sky: 0xb09a9c, earth: 0x7a5038, fill: 3.3 },
    shafts: { strength: 0.13, colour: [1, 0.5, 0.22] }, air: { strength: 0.008, colour: [1, 0.48, 0.2] },
    water: { glint: [1, 0.55, 0.28], pale: [0.62, 0.52, 0.56] },
    motes: { dust: [1, 0.75, 0.6], flies: 0.54, fly: 1.1 }, awake: 0.6,
  },
  night: {
    haze: { colour: 0x1f3452, density: 0.02, glow: [0.3, 0.45, 0.8], glowStrength: 0.2 },
    sky: { zenith: [0.008, 0.02, 0.06], trees: [0.004, 0.008, 0.014], disc: [0, 0, 0], stars: 1 },
    light: { sun: 0xa9c4ff, strength: 3.4, sky: 0x6f8fce, earth: 0x2a3850, fill: 2.1 },
    shafts: { strength: 0.022, colour: [0.55, 0.72, 1] }, air: { strength: 0.0016, colour: [0.5, 0.68, 1] },
    water: { glint: [0.4, 0.5, 0.7], pale: [0.12, 0.17, 0.26] },
    motes: { dust: [0.12, 0.16, 0.22], flies: 1, fly: 1.5 }, awake: 0,
  },
} satisfies Record<string, Look>;

export type LookName = keyof typeof looks;
/** The clock, or one time of day for good. */
export type TimeOfDay = 'moving' | LookName;

const degrees = 180 / Math.PI;
/** Where the sun has always stood: degrees round, and degrees up. */
const [round, up] = [Math.atan2(SUN.x, SUN.z) * degrees, Math.atan2(SUN.y, Math.hypot(SUN.x, SUN.z)) * degrees];

/** One whole day, in minutes of play. Between two entries of any list, values change steadily. */
export const daylightConfig = {
  minutes: 24,
  /** The time each look is at its height, which is also where the setting holds it. */
  peak: { dawn: 1.5, morning: 4.5, midday: 9.5, dusk: 17.5, night: 21.5 } satisfies Record<LookName, number>,
  looks: [[1.5, 'dawn'], [4.5, 'morning'], [9.5, 'midday'], [14, 'morning'], [17.5, 'dusk'], [20.5, 'night'], [22.5, 'night'], [25.5, 'dawn']] satisfies [number, LookName][],
  /** Minute, degrees round and degrees up. */
  sun: [[0, 66, 9], [1.5, 60, 14], [4.5, round, up], [9.5, 0, 60], [14, -28, 34], [17.5, -42, 13], [19, -46, 8]],
  moon: [[19, 48, 16], [21.5, 33, 25], [24, 14, 34]],
  /** Strength of the sun or moon. It is nothing at the two moments when one takes over from the other. */
  strength: [[0, 0], [1.2, 1], [17.6, 1], [19, 0], [20.2, 1], [23, 1], [24, 0]],
  /** How much more light the sky gives at those two moments. */
  afterglow: 1.6,
} as const;
