import { Vector3 } from 'three';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { Limb } from './limb';

/**
 * All the rock that can be climbed, as something paws can hold. Unlike a trunk it has no middle
 * line: only a surface, which is the one that is solid.
 */
export class Rock extends Limb {
  private readonly spot = new Vector3();
  private readonly facing = new Vector3();

  constructor(private readonly physics: PhysicsWorld) {
    super({ name: 'Rock', kind: 'trunk', climbable: true, climbTo: 1, points: [[0, 0, 0, 0], [0, 1, 0, 0]] });
  }

  override get rough(): boolean {
    return true;
  }

  override surface(point: Vector3, onRock: Vector3, normal: Vector3): number {
    const gap = this.physics.rockSurface(point, onRock, normal);
    if (gap !== null) return gap;
    // Nothing near: as if there were flat rock a long way below.
    normal.set(0, 1, 0);
    onRock.copy(point).addScaledVector(normal, -9);
    return 9;
  }

  override gap(point: Vector3): number {
    return this.surface(point, this.spot, this.facing);
  }
}
