import type { LimbData } from './limb';
import type { VineData } from './vine';

/**
 * The great climbing trees and the routes between them, high above the forest floor.
 * To add one, add it here. Bark, collision, climbing, shade and leaves all follow.
 *
 *   Grove <- Warden <-> Elder <-> Sentinel -> Lookout and the glade
 *                        |                        |
 *             Watcher <-> Falls -> the pool     Hermit -> Grove
 */
interface Bough {
  /** Where it points: towards this x and z. */
  to: readonly [number, number];
  /** Height at which it leaves the trunk, how far it reaches, and how much its end rises. */
  up: number; long: number; rise?: number;
}
export interface GreatTree { name: string; x: number; z: number; radius: number; height: number; boughs: readonly Bough[] }

export const GREAT_TREES: readonly GreatTree[] = [
  { name: 'Elder', x: 13, z: -1, radius: 0.95, height: 27, boughs: [
    { to: [16, 12], up: 5.2, long: 7 },
    { to: [21, -10], up: 9.4, long: 7 },
    { to: [-3.5, -10], up: 12.6, long: 8.5 },
    { to: [16, 12], up: 15.2, long: 7 },
  ] },
  { name: 'Sentinel', x: 16, z: 12, radius: 0.8, height: 25, boughs: [
    { to: [13, -1], up: 5, long: 6 },
    { to: [3, 15.5], up: 9.6, long: 7 },
    { to: [13, -1], up: 13.6, long: 6 },
  ] },
  { name: 'Watcher', x: 21, z: -10, radius: 0.8, height: 25, boughs: [
    { to: [18.5, -19.2], up: 6, long: 5, rise: 0.1 },
    { to: [13, -1], up: 7.6, long: 5.5 },
    { to: [18.5, -19.2], up: 11.6, long: 5 },
  ] },
  { name: 'Falls', x: 18.5, z: -19.2, radius: 0.75, height: 24, boughs: [
    { to: [24.4, -26.4], up: 8.6, long: 8 },
    { to: [21, -10], up: 5.6, long: 4 },
    { to: [21, -10], up: 10.8, long: 4 },
  ] },
  { name: 'Warden', x: -3.5, z: -10, radius: 0.9, height: 26, boughs: [
    { to: [-9.7, -2], up: 5.6, long: 7.5 },
    { to: [13, -1], up: 8.4, long: 7 },
    { to: [13, -1], up: 15.4, long: 8 },
  ] },
  { name: 'Hermit', x: -10.5, z: 15.5, radius: 0.8, height: 25, boughs: [
    { to: [0, 14], up: 6.6, long: 5.4 },
    { to: [-13.3, 4.3], up: 8.4, long: 5 },
  ] },
];

/** A share of a great trunk's height, up to which it can be climbed. Its crown starts above. */
export const CLIMBED = 0.66;

export const createCanopy = (groundHeight: (x: number, z: number) => number): LimbData[] => GREAT_TREES.flatMap((tree) => createGreatTree(tree, groundHeight));

/** The trunk, then its branches. */
export function createGreatTree({ name, x, z, radius, height, boughs }: GreatTree, groundHeight: (x: number, z: number) => number): LimbData[] {
  const base = groundHeight(x, z);
  const trunk: LimbData = {
    name, kind: 'trunk', climbable: true, climbTo: CLIMBED,
    // A gentle flare: steeper, and paws could not follow it.
    points: ([[-0.6, 1.5], [0.4, 1.24], [1.8, 1.07], [4, 1], [height * 0.5, 0.84], [height * 0.75, 0.62], [height, 0.14]] as const)
      .map(([up, girth], i) => [x + (i > 2 ? Math.sin(i * 2.1) * 0.06 : 0), base + up, z + (i > 2 ? Math.cos(i * 1.7) * 0.06 : 0), girth * radius]),
  };
  return [trunk, ...boughs.map(({ to, up, long, rise = 0.25 }, i): LimbData => {
    const far = Math.hypot(to[0] - x, to[1] - z);
    const [dx, dz] = [(to[0] - x) / far, (to[1] - z) / far];
    const bend = i % 2 ? 0.28 : -0.28;
    const at = (along: number, side: number, high: number, girth: number): readonly [number, number, number, number] =>
      [x + dx * along - dz * side, base + up + high, z + dz * along + dx * side, girth];
    return {
      name: `${name} branch ${i + 1}`, kind: 'branch', climbable: true, climbTo: 0.93,
      points: [at(0, 0, -0.45, 0.3), at(radius + 0.5, 0, -0.08, 0.26), at(long * 0.5, bend, 0, 0.2), at(long * 0.8, bend * 0.6, rise * 0.5, 0.15), at(long, 0, rise, 0.09)],
    };
  })];
}

/** Vines hanging in the gaps. */
export const CANOPY_VINES: readonly VineData[] = [
  { limb: 'Elder branch 3', at: 0.88, length: 8 },
  { limb: 'Falls branch 1', at: 0.9, length: 6.4 },
  { limb: 'Sentinel branch 2', at: 0.88, length: 5.5 },
];

/** Every way across that has to work. Checked by running each one with ordinary inputs. */
export const ROUTES: readonly { from: string; to: string }[] = [
  { from: 'Elder branch 1', to: 'Sentinel' }, { from: 'Elder branch 2', to: 'Watcher' }, { from: 'Elder branch 3', to: 'Warden' }, { from: 'Elder branch 4', to: 'Sentinel' },
  { from: 'Sentinel branch 1', to: 'Elder' }, { from: 'Sentinel branch 2', to: 'Lookout' }, { from: 'Sentinel branch 3', to: 'Elder' },
  { from: 'Watcher branch 1', to: 'Falls' }, { from: 'Watcher branch 2', to: 'Elder' }, { from: 'Watcher branch 3', to: 'Falls' },
  { from: 'Falls branch 1', to: 'water' }, { from: 'Falls branch 2', to: 'Watcher' }, { from: 'Falls branch 3', to: 'Watcher' },
  { from: 'Warden branch 1', to: 'Pine' }, { from: 'Warden branch 3', to: 'Elder' },
  { from: 'Hermit branch 1', to: 'Lookout' }, { from: 'Hermit branch 2', to: 'Oak' }, { from: 'Lookout branch 2', to: 'Hermit' },
];
