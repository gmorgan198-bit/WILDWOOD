import type { LimbData } from './limb';

/**
 * The climbing test area: three trees whose branches meet. To add a tree, add its
 * limbs here. Nothing else needs to change.
 */
export const GROVE = { x: -11.5, z: 1.8, radius: 6.5 } as const;

type Point = readonly [number, number, number, number];

export function createGrove(groundHeight: (x: number, z: number) => number): LimbData[] {
  const limbs: LimbData[] = [];
  const tree = (name: string, x: number, z: number, trunk: readonly Point[], branches: readonly (readonly Point[])[]): void => {
    const base = groundHeight(x, z);
    const place = (points: readonly Point[]): Point[] => points.map(([px, py, pz, r]) => [x + px, base + py, z + pz, r]);
    limbs.push({ name, kind: 'trunk', climbable: true, points: place(trunk), climbTo: 0.8 });
    branches.forEach((points, i) => {
      limbs.push({ name: `${name} branch ${i + 1}`, kind: 'branch', climbable: true, points: place(points), climbTo: 0.9 });
    });
  };

  // Heights are above the foot of each tree. Branch roots sit inside the trunk.
  tree('Oak', -9.4, 1.6, [[0, -0.5, 0, 0.44], [0.02, 0.6, 0, 0.36], [-0.05, 3, 0.05, 0.31], [0.06, 5.6, -0.04, 0.25], [0.02, 8.4, 0, 0.12]], [
    [[-0.05, 3.0, 0.05, 0.19], [-0.9, 3.3, 0.55, 0.17], [-2.2, 3.35, 1.2, 0.14], [-3.3, 3.5, 1.8, 0.09]],
    [[0.02, 4.5, 0, 0.17], [-0.3, 4.75, -0.9, 0.14], [-1.1, 4.8, -1.9, 0.10], [-1.7, 5.0, -2.6, 0.06]],
    [[0, 3.8, 0, 0.13], [0.9, 4.2, 0.3, 0.10], [1.9, 4.5, 0.5, 0.05]],
  ]);
  tree('Beech', -13.3, 4.3, [[0, -0.5, 0, 0.36], [0, 0.6, 0, 0.29], [0.08, 2.8, -0.06, 0.26], [-0.04, 5.2, 0.04, 0.21], [0, 7.8, 0, 0.10]], [
    [[0.06, 2.3, -0.05, 0.16], [0.3, 2.55, -1.0, 0.14], [0.6, 2.6, -2.3, 0.11], [0.7, 2.7, -3.4, 0.07]],
    [[-0.02, 4.0, 0, 0.13], [-1.0, 4.4, 0.4, 0.10], [-1.9, 4.8, 0.6, 0.05]],
  ]);
  tree('Pine', -11.7, -1.0, [[0, -0.5, 0, 0.40], [0, 0.6, 0, 0.33], [0, 3.2, 0, 0.29], [0, 6, 0, 0.23], [0, 9, 0, 0.11]], [
    [[0, 3.6, 0, 0.16], [-0.4, 3.85, 1.0, 0.14], [-0.9, 3.9, 2.3, 0.10], [-1.2, 4.0, 3.2, 0.06]],
    [[0, 2.6, 0, 0.14], [0.9, 2.95, -0.5, 0.12], [2.0, 3.1, -0.8, 0.07]],
  ]);
  return limbs;
}
