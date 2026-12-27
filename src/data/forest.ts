import { Vector3 } from 'three';

/** Where the sun is. Light, shadow, haze, water and sun shafts all use this. */
export const SUN = new Vector3(15, 11.8, 12.5);

/** How the forest is laid out and drawn. Distances in metres, colours as linear light unless hex. */
export const forestConfig = {
  giants: {
    /** Radius above the flare, height, least gap between two, and how many are tried for. */
    radius: [0.8, 1.75], height: [27, 36], gap: 7, count: 90, reach: 76,
    /** The first few stand in chosen places, near the start: x, z, radius. */
    chosen: [[6.2, 9.8, 1.5], [-9.5, -11.8, 1.7], [2.6, -15.5, 1.45]],
    /** Always this clear of clearings, water and the start. */
    margin: 0.7, start: 7.5,
  },
  /** Bare earth walked along: from the start to each part of the wood. */
  trails: [
    [[0, 0], [-4, 1], [-8, 3.4]],
    [[0, 0], [0.6, 7], [2, 13], [1, 22], [1, 31], [4, 38], [14, 39], [25, 38]],
    [[0, 0], [5, 1.8], [10, 3.2], [15, 6]],
    [[0, 0], [3, -8], [9, -14], [11, -20]],
    [[9, -14], [18, -17], [27, -17], [40, -15], [46, -20]],
    [[-8, 3.4], [-16, -4], [-22, -14], [-30, -17]],
  ],
  trailWidth: 0.9,
  plants: { ferns: 10500, shrubs: 1000, sorrel: 9500 },
  haze: { colour: 0x63796c, density: 0.0225, glow: [1, 0.9, 0.66], glowStrength: 0.42 },
  sky: { zenith: [0.34, 0.46, 0.5], trees: [0.05, 0.075, 0.06] },
  light: { sun: 0xffe2b0, strength: 6.4, sky: 0xbccdc6, earth: 0x55542f, fill: 2.6 },
  moss: { dark: [0.022, 0.034, 0.006], bright: [0.088, 0.112, 0.014] },
  wind: { sway: 1, gust: 0.55 },
  shafts: { spacing: 7.5, length: 15, width: [0.7, 2.1], strength: 0.1 },
} as const;

export type Quality = 'low' | 'medium' | 'high';

/** Everything the quality setting changes. */
export const qualityLevels: Record<Quality, {
  /** Most screen pixels drawn per page pixel. */
  pixelRatio: number;
  /** Share of the small plants drawn, and how far off they and near trees are drawn in full. */
  plants: number; plantReach: number; detail: number;
  shafts: boolean;
  /** Share of the falling leaves, pollen and dust. */
  drift: number;
}> = {
  low: { pixelRatio: 1, plants: 0.5, plantReach: 18, detail: 0.65, shafts: false, drift: 0.35 },
  medium: { pixelRatio: 1.5, plants: 0.8, plantReach: 26, detail: 1, shafts: true, drift: 0.7 },
  high: { pixelRatio: 2, plants: 1, plantReach: 36, detail: 1.35, shafts: true, drift: 1 },
};
