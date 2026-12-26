import { type Bone, MathUtils, Vector3 } from 'three';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const CLEARANCE = 0.05;
const MAX_LIFT = 0.9;

/** Lifts the tail over ground it would otherwise pass through. */
export class TailGuard {
  private readonly base: Bone;
  private readonly joints: Bone[];
  private readonly origin = new Vector3();
  private readonly point = new Vector3();
  private lift = 0;

  constructor(rig: CreatureRig, private readonly physics: PhysicsWorld) {
    this.base = rig.bone('tail1');
    this.joints = ['tail3', 'tail5', 'tail7', 'rudderL'].map((name) => rig.bone(name));
  }

  update(view: CharacterView, seconds: number): void {
    this.base.getWorldPosition(this.origin);
    let needed = 0;
    for (const joint of this.joints) {
      joint.getWorldPosition(this.point);
      const ground = this.physics.heightBelow(this.point.x, view.position.y + 0.5, this.point.z, 1.6);
      if (ground === null) continue;
      const short = ground + CLEARANCE - this.point.y;
      if (short > 0) needed = Math.max(needed, short / Math.max(this.point.distanceTo(this.origin), 0.1));
    }
    // Rises quickly, settles slowly.
    const target = Math.min(needed * 1.15, MAX_LIFT);
    this.lift = MathUtils.damp(this.lift, target, target > this.lift ? 28 : 7, seconds);
    if (this.lift < 0.001) return;
    this.base.rotateX(this.lift);
    this.base.updateMatrixWorld(true);
  }
}
