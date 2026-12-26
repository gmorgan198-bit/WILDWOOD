import { type Bone, MathUtils, Vector3 } from 'three';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const CLEARANCE = 0.05;
const MAX_LIFT = 0.9;
const TAIL_LENGTH = 0.68;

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
    if (view.climb.phase !== 'off') return this.hang(view, seconds);
    let needed = 0;
    for (const joint of this.joints) {
      joint.getWorldPosition(this.point);
      // In flight a branch overhead is not something to lift the tail over.
      const ground = view.grounded
        ? this.physics.heightBelow(this.point.x, view.position.y + 0.5, this.point.z, 1.6)
        : this.physics.floorBelow(this.point.x, view.position.y + 0.5, this.point.z, 1.6);
      if (ground === null) continue;
      const short = ground + CLEARANCE - this.point.y;
      if (short > 0) needed = Math.max(needed, short / Math.max(this.point.distanceTo(this.origin), 0.1));
    }
    this.raise(Math.min(needed * 1.15, MAX_LIFT), seconds);
  }

  /** Low on a trunk the tail hangs into the ground, so it swings out over it. */
  private hang(view: CharacterView, seconds: number): void {
    // Only matters once the body is upright against the trunk.
    const upright = MathUtils.clamp(this.point.set(0, 0, 1).applyQuaternion(view.attitude).y, 0, 1);
    const floor = this.physics.floorBelow(this.origin.x, view.position.y + 0.3, this.origin.z, 1.6);
    let target = 0;
    if (floor !== null) {
      const clear = this.origin.y - floor - CLEARANCE;
      if (clear < TAIL_LENGTH) target = Math.acos(MathUtils.clamp(clear / TAIL_LENGTH, 0, 1)) * upright;
    }
    this.raise(target, seconds);
  }

  /** Rises quickly, settles slowly. */
  private raise(target: number, seconds: number): void {
    this.lift = MathUtils.damp(this.lift, target, target > this.lift ? 28 : 7, seconds);
    if (this.lift < 0.001) return;
    this.base.rotateX(this.lift);
    this.base.updateMatrixWorld(true);
  }
}
