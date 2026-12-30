import { Vector3 } from 'three';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { groundHeight, nearCrag } from '../world/layout';
import type { Limb } from '../world/limb';
import { limbPoint } from '../world/limb';
import { nearWater } from '../world/river';
import type { Stem } from '../world/stem';

const ahead = new Vector3();

/** Finds places for animals to be, and clear ways between them. */
export class Places {
  constructor(private readonly physics: PhysicsWorld, private readonly limbs: readonly Limb[], private readonly giants: readonly Stem[]) {}

  /** The top of the ground, or of a rock or log lying on it. Null in the water. */
  floor(x: number, z: number, out: Vector3): Vector3 | null {
    if (nearWater(x, z, 0.4) || nearCrag(x, z)) return null;
    const y = this.physics.floorBelow(x, groundHeight(x, z) + 5, z, 8);
    return y === null ? null : out.set(x, y, z);
  }

  /** Whether a place is clear of the folds of the great trees, whose collision shapes are plainer than their bark. */
  outside(point: Vector3, room: number): boolean {
    return this.giants.every((giant) => Math.hypot(giant.foot.x - point.x, giant.foot.z - point.z) > 7 || giant.gap(point) > room);
  }

  /** Places to perch on branches near a point. */
  perches(x: number, z: number, reach: number): Vector3[] {
    const here = limbPoint();
    return this.limbs.flatMap((limb) => {
      if (limb.data.kind !== 'branch') return [];
      return [0.45, 0.6, 0.75].flatMap((share) => {
        const { centre, radius } = limb.at(limb.length * share, here);
        return Math.hypot(centre.x - x, centre.z - z) < reach ? [centre.clone().setY(centre.y + radius)] : [];
      });
    });
  }

  /** Whether something this big can go straight from one place to another. */
  clear(from: Vector3, to: Vector3, radius: number): boolean {
    const far = ahead.subVectors(to, from).length();
    return far < 0.01 || this.physics.castSphere(from, ahead.divideScalar(far), radius, far) === null;
  }
}
