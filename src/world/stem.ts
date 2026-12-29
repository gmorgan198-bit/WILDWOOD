import { MathUtils, type Vector3 } from 'three';
import { movementConfig } from '../data/movement';
import { giantRadius, GIANT_HEIGHT } from './giant';
import type { WorldLayout } from './layout';
import { Limb, type LimbPoint } from './limb';
import { SLIM } from './slim';

/** Starts this far under the ground, so a slope never shows its end. */
const SUNK = 0.4;
/** Share of the height that is thick enough to hold on to. */
const CLIMBED = { slim: 0.72, giant: 0.64 } as const;
/** Half the angle from one buttress to the next, and a little more. */
const LOOK_ROUND = 0.75;
const HEIGHTS = [0, 0.3, 0.8, 1.6, 3, 6, 12, 18, 24, GIANT_HEIGHT] as const;

/**
 * The upright trunk of a forest tree, as something to climb. It is drawn and made solid as one
 * of many alike, so it only adds the surface: round, or following the buttresses of a great tree.
 */
export class Stem extends Limb {
  constructor(name: string, climbable: boolean, readonly foot: { x: number; y: number; z: number }, height: number, climbTo: number,
    radiusAt: (up: number) => number, heights: readonly number[],
    /** Bark at a height and a direction round the trunk, where that is not round. */
    private readonly ribs?: (up: number, angle: number) => number) {
    super({
      name, kind: 'trunk', climbable, climbTo: (height * climbTo + SUNK) / (height + SUNK),
      points: [[foot.x, foot.y - SUNK, foot.z, radiusAt(0)], ...heights.map((up): [number, number, number, number] => [foot.x, foot.y + up, foot.z, radiusAt(up)])],
    });
  }

  override get round(): boolean {
    return !this.ribs;
  }

  override nearest(point: Vector3): number {
    return MathUtils.clamp(point.y - this.foot.y + SUNK, 0, this.length);
  }

  /** Beside a buttress the closest bark is not straight in towards the middle, so it looks to both sides. */
  override closest(point: Vector3, onBark: Vector3, outward: Vector3): number {
    const straight = this.surface(point, onBark, outward);
    if (!this.ribs || straight <= 0) return straight;
    const [x, z, up] = [point.x - this.foot.x, point.z - this.foot.z, onBark.y - this.foot.y];
    const facing = Math.atan2(outward.x, outward.z);
    let [best, gap] = [facing, straight];
    for (let turn = -LOOK_ROUND; turn <= LOOK_ROUND; turn += 0.05) {
      const radius = this.ribs(up, facing + turn);
      const far = Math.hypot(Math.sin(facing + turn) * radius - x, Math.cos(facing + turn) * radius - z);
      if (far < gap) [best, gap] = [facing + turn, far];
    }
    outward.set(Math.sin(best), 0, Math.cos(best));
    onBark.set(this.foot.x, onBark.y, this.foot.z).addScaledVector(outward, this.ribs(up, best));
    return gap;
  }

  override bark(here: LimbPoint, outward: Vector3): number {
    return this.ribs ? this.ribs(here.centre.y - this.foot.y, Math.atan2(outward.x, outward.z)) : here.radius;
  }
}

/** In the same order as the layout's trees and giants. */
export interface Stems { readonly trees: Stem[]; readonly giants: Stem[] }

/** Every trunk in the forest that is not one of the hand-made climbing trees. */
export function createStems({ river, trees, giants }: Pick<WorldLayout, 'river' | 'trees' | 'giants'>): Stems {
  if (!river) return { trees: [], giants: [] };
  return {
    trees: trees.map((tree, i) => {
      const height = SLIM.height * tree.scale;
      return new Stem(`Slender ${i}`, true, tree, height, CLIMBED.slim, (up) => SLIM.radius * tree.scale * (1 - (0.8 * up) / height), [height]);
    }),
    giants: giants.map((giant, i) => {
      const { radius, tall, yaw } = giant;
      const ribs = (up: number, angle: number): number => giantRadius(angle - yaw, up / tall) * radius;
      // As wide as the widest rib, so the whole foot is found when near.
      const widest = (up: number): number => Math.max(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => ribs(up, k * 0.524)));
      // The outermost stand past the edge of the world, to be looked at.
      const inside = Math.hypot(giant.x, giant.z) + widest(0) + 0.5 < movementConfig.worldRadius;
      return new Stem(`Giant ${i}`, inside, giant, GIANT_HEIGHT * tall, CLIMBED.giant, widest, HEIGHTS.slice(1).map((up) => up * tall), ribs);
    }),
  };
}
