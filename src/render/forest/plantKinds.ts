import { forestConfig } from '../../data/forest';

/** The small plants: how many there are in the first wood, and how each kind likes to grow. */
export interface PlantKind {
  readonly count: number;
  /** How many of the places tried are taken where growth is thickest, and the least growth it needs. */
  readonly thickest: number; readonly least: number;
  /** Moves its drifts away from those of other kinds. */
  readonly salt: number;
  readonly size: readonly [number, number];
  readonly light: readonly [number, number];
  /** How many more grow under larches, among the stones and in the hollows, for each one in the old wood. */
  readonly among: readonly [larch: number, stones: number, hollow: number];
}

const { plants } = forestConfig;
export const plantKinds = {
  ferns: { count: plants.ferns, thickest: 1, least: 0.45, salt: 0, size: [0.42, 1.05], light: [0.62, 0.95], among: [0.25, 0.6, 1.6] },
  shrubs: { count: plants.shrubs, thickest: 0.7, least: 0.45, salt: 17, size: [0.45, 0.95], light: [0.6, 0.85], among: [0.5, 0.5, 1.3] },
  sorrel: { count: plants.sorrel, thickest: 1, least: 0.45, salt: 31, size: [0.7, 1.4], light: [0.65, 0.95], among: [0.15, 0.5, 1.5] },
  /** From here on only for the setting with everything. */
  moreFerns: { count: plants.moreFerns, thickest: 1, least: 0.45, salt: 5, size: [0.55, 1.45], light: [0.62, 0.95], among: [0.2, 0.55, 1.6] },
  grass: { count: plants.grass, thickest: 1.6, least: 0.12, salt: 53, size: [0.6, 1.5], light: [0.7, 1], among: [1.9, 1, 0.8] },
} as const satisfies Record<string, PlantKind>;
