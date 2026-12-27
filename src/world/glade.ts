import type { LimbData } from './limb';
import type { VineData } from './vine';

/**
 * The gliding and swinging course: tall trees in clearings, with vines in the gaps.
 * To add to it, add limbs and vines here. Nothing else needs to change.
 *
 * 1. Practice vine: hangs near the ground beside the Lookout. Jump and grab.
 * 2. Long way: Lookout's high branch, over the gap to Arch's vine, swing, land on Far.
 * 3. Twin vines: Far's high branch to one vine, then another, then End.
 * 4. Open glide: Lookout straight past the vine to Far's trunk, with no help.
 */
export const CLEARINGS = [
  { x: 0, z: 15, radius: 6 }, { x: 1, z: 22, radius: 6.5 }, { x: 1, z: 30, radius: 6.5 }, { x: 2, z: 38, radius: 7 },
  { x: 10, z: 39, radius: 6.5 }, { x: 17, z: 38, radius: 6.5 }, { x: 24, z: 38, radius: 5.5 },
] as const;

type Point = readonly [number, number, number, number];

export function createGlade(groundHeight: (x: number, z: number) => number): LimbData[] {
  const limbs: LimbData[] = [];
  const tree = (name: string, x: number, z: number, height: number, girth: number, branches: readonly (readonly Point[])[]): void => {
    const base = groundHeight(x, z);
    const place = (points: readonly Point[]): Point[] => points.map(([px, py, pz, r]) => [x + px, base + py, z + pz, r]);
    const trunk: Point[] = [[0, -0.5, 0, girth * 1.25], [0, 0.6, 0, girth], [0.05, height * 0.4, 0.04, girth * 0.9], [-0.04, height * 0.75, 0, girth * 0.7], [0, height, 0, 0.1]];
    limbs.push({ name, kind: 'trunk', climbable: true, points: place(trunk), climbTo: 0.86 });
    branches.forEach((points, i) => {
      limbs.push({ name: `${name} branch ${i + 1}`, kind: 'branch', climbable: true, points: place(points), climbTo: 0.92 });
    });
  };

  tree('Lookout', 0, 14, 13, 0.36, [
    [[0, 8.3, 0, 0.2], [0, 8.6, 1.1, 0.18], [0, 8.65, 2.5, 0.155], [0, 8.75, 4.2, 0.1]],
    [[0, 6.4, 0, 0.16], [-1.2, 6.8, 0, 0.14], [-2.6, 6.95, 0.1, 0.12], [-3.8, 7.0, 0.1, 0.07]],
    [[0, 4.6, 0, 0.16], [1.0, 4.9, 0.5, 0.14], [2.2, 4.95, 1.1, 0.11], [3.2, 5.05, 1.6, 0.06]],
  ]);
  tree('Arch', 4.4, 26.5, 14.5, 0.36, [
    [[0, 11.9, 0, 0.2], [-1.4, 12.4, 0, 0.17], [-3.2, 12.5, 0, 0.14], [-5.4, 12.6, 0, 0.08]],
    [[0, 6.3, 0, 0.16], [0.4, 6.6, 1.1, 0.14], [0.7, 6.65, 2.4, 0.11], [0.9, 6.7, 3.5, 0.06]],
  ]);
  tree('Far', 0, 41, 13.5, 0.38, [
    [[0, 4.5, 0, 0.19], [0, 4.75, -1.2, 0.17], [0, 4.7, -3.2, 0.15], [0, 4.6, -6.2, 0.1]],
    [[0, 8.4, 0, 0.2], [1.2, 8.7, -0.3, 0.18], [2.6, 8.75, -0.6, 0.155], [4.2, 8.85, -0.9, 0.1]],
  ]);
  tree('Twin', 13.8, 43.6, 14.5, 0.36, [
    [[0, 11.6, 0, 0.18], [-1.4, 12.1, -1.4, 0.16], [-2.7, 12.2, -2.9, 0.13], [-3.8, 12.3, -4.3, 0.08]],
    [[0, 11.0, 0, 0.18], [1.4, 11.5, -1.6, 0.16], [2.8, 11.6, -3.3, 0.13], [3.8, 11.7, -4.8, 0.08]],
  ]);
  tree('End', 28, 39.2, 12, 0.36, [
    [[0, 4.4, 0, 0.18], [-1.2, 4.65, 0, 0.165], [-3.2, 4.6, 0, 0.145], [-5.6, 4.5, 0, 0.09]],
  ]);
  return limbs;
}

/** Vines hang from a named branch, a share of the way along it. */
export const VINES: readonly VineData[] = [
  { limb: 'Lookout branch 2', at: 0.78, length: 5.6 },
  { limb: 'Arch branch 1', at: 0.8, length: 10.3 },
  { limb: 'Twin branch 1', at: 0.8, length: 8.6 },
  { limb: 'Twin branch 2', at: 0.8, length: 8.4 },
];
