import { Vector3 } from 'three';
import { movementConfig } from '../data/movement';
import type { PhysicsWorld } from '../physics/physicsWorld';

const { spheres } = movementConfig.body;
const MIN_UP = Math.cos(movementConfig.slope.maxAngle);
const PASSES = 3;

/** Keeps the long body out of the world: three spheres pushed clear of surfaces. */
export class BodyCollider {
  private readonly centre = new Vector3();
  private readonly normal = new Vector3();

  constructor(private readonly physics: PhysicsWorld) {}

  /**
   * Moves `feet` out of anything solid and removes velocity going into it.
   * @param level 1 with the body level, 0 upright, as when it has just let go of a trunk.
   * @param rise change in ground height per metre forward, so the head follows a slope.
   */
  resolve(feet: Vector3, velocity: Vector3, yaw: number, rise: number, grounded: boolean, level = 1): void {
    for (let pass = 0; pass < PASSES; pass++) {
      let touched = false;
      for (const sphere of spheres) {
        this.centre.set(
          feet.x + Math.sin(yaw) * sphere.forward * level,
          feet.y + sphere.height + rise * sphere.forward,
          feet.z + Math.cos(yaw) * sphere.forward * level,
        );
        let depth = this.physics.overlap(this.centre, sphere.radius, this.normal);
        if (depth <= 0) continue;
        if (grounded) {
          // The ground sensor owns height. Only steep things block.
          if (this.normal.y >= MIN_UP) continue;
          const flat = Math.hypot(this.normal.x, this.normal.z);
          if (flat < 0.2) continue;
          this.normal.set(this.normal.x / flat, 0, this.normal.z / flat);
          depth = Math.min(depth / flat, sphere.radius);
        }
        touched = true;
        feet.addScaledVector(this.normal, depth);
        const into = velocity.dot(this.normal);
        if (into < 0) velocity.addScaledVector(this.normal, -into);
      }
      if (!touched) return;
    }
  }
}
