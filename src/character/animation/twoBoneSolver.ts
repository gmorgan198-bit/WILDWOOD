import { type Bone, MathUtils, Quaternion, Vector3 } from 'three';
import { setWorldTurn, turnInWorld } from './creatureRig';

/** Bends a two-bone limb to reach a point, keeping its current bend direction. */
export class TwoBoneSolver {
  private readonly root = new Vector3();
  private readonly joint = new Vector3();
  private readonly tip = new Vector3();
  private readonly ahead = new Vector3();
  private readonly side = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly turn = new Quaternion();
  private readonly endTurn = new Quaternion();

  /** @param endTurn how the paw should be turned. Left out, it keeps the angle the clip gave it. */
  solve(upper: Bone, lower: Bone, end: Bone, target: Vector3, endTurn?: Quaternion): void {
    const { root, joint, tip, ahead, side, from, to, turn } = this;
    upper.getWorldPosition(root);
    lower.getWorldPosition(joint);
    end.getWorldPosition(tip);
    if (endTurn) this.endTurn.copy(endTurn);
    else if (tip.distanceToSquared(target) < 1e-8) return;
    else end.getWorldQuaternion(this.endTurn);

    const a = root.distanceTo(joint);
    const b = joint.distanceTo(tip);
    // Current bend direction, square to the line from root to tip.
    ahead.subVectors(tip, root).normalize();
    side.subVectors(joint, root).addScaledVector(ahead, -from.subVectors(joint, root).dot(ahead));

    ahead.subVectors(target, root);
    const reach = MathUtils.clamp(ahead.length(), Math.abs(a - b) + 0.02, (a + b) * 0.978);
    ahead.normalize();
    side.addScaledVector(ahead, -side.dot(ahead)).normalize();
    const along = (a * a - b * b + reach * reach) / (2 * reach);
    const out = Math.sqrt(Math.max(a * a - along * along, 0));

    from.subVectors(joint, root).normalize();
    to.copy(ahead).multiplyScalar(along).addScaledVector(side, out).normalize();
    turnInWorld(upper, turn.setFromUnitVectors(from, to));

    lower.getWorldPosition(joint);
    end.getWorldPosition(tip);
    from.subVectors(tip, joint).normalize();
    to.copy(root).addScaledVector(ahead, reach).sub(joint).normalize();
    turnInWorld(lower, turn.setFromUnitVectors(from, to));
    setWorldTurn(end, this.endTurn);
  }
}
