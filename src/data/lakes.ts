/** The lakes beyond the first wood, as plain data. Distances in metres. Ground, water, physics, plants and rocks all follow. */
export interface LakeData {
  readonly name: string;
  readonly x: number; readonly z: number;
  /** From the middle to the shore, before it wanders in and out. */
  readonly radius: number;
  /** Height of the still surface, a little below the lowest ground round it. */
  readonly level: number;
  /** Deepest water, and how far out from the shore the bed goes on falling. */
  readonly depth: number; readonly shelf: number;
  /** Makes each shore its own shape. */
  readonly seed: number;
  /** Boulders lying in it. */
  readonly boulders: number;
  readonly island?: { readonly x: number; readonly z: number; readonly radius: number };
}

export const LAKES: readonly LakeData[] = [
  { name: 'Mist Water', x: -20, z: -160, radius: 28, level: 1.3, depth: 9, shelf: 15, seed: 1.3, boulders: 16 },
  { name: 'Stone Tarn', x: -190, z: 0, radius: 29, level: -2.2, depth: 13, shelf: 13, seed: 4.1, boulders: 46 },
  { name: 'Gold Lake', x: 170, z: -90, radius: 30, level: -0.5, depth: 10, shelf: 17, seed: 2.6, boulders: 18 },
  { name: 'Hollow Lake', x: -10, z: 270, radius: 30, level: -3.4, depth: 11, shelf: 16, seed: 5.5, boulders: 20 },
  { name: 'Old Mere', x: 340, z: 170, radius: 34, level: -5.7, depth: 16, shelf: 18, seed: 0.4, boulders: 30, island: { x: 351, z: 160, radius: 6.5 } },
  { name: 'Far Mere', x: -160, z: -350, radius: 30, level: -6.4, depth: 14, shelf: 15, seed: 3.3, boulders: 24 },
];

export const lakeConfig = {
  /** Beside the water the bank rises to the land over `bank`, or up to `fade` more where the land is high. Past low land's bank, anything too low to hold it in is built up over `fade`. */
  bank: 12, fade: 6, rim: 0.5,
  /** Slope of the bed and the bank right at the water's edge. */
  edge: 0.2,
  /** The shallows go down to this depth over about this far, before the bed falls away. */
  shallows: { depth: 0.9, far: 3.2, falls: 3.5 },
  /** Boulders: smallest and largest, and how far out from the shore they lie. */
  boulders: { size: [1.1, 4.6], from: 2.2 },
  /** Plants tried for in each square metre, and the depths each grows at. */
  plants: {
    reeds: { share: 2.6, depth: [-0.12, 0.55], height: [0.9, 1.7] },
    lilies: { share: 0.8, depth: [0.5, 2.2], height: [0.7, 1.4] },
    weeds: { share: 0.75, depth: [1.1, 8.5], height: [0.8, 3.4] },
  },
} as const;
