import { MathUtils, Quaternion, Vector3 } from 'three';
import type { Limb } from '../world/limb';

export type TreeMoveKind = 'flip' | 'turn' | 'pullUp' | 'stepDown' | 'settle' | 'dropOff'
  | 'reachUnder' | 'swingUnder' | 'swingUp';

/** The middle of the body and how it is turned. */
export interface Pose {
  readonly centre: Vector3;
  readonly attitude: Quaternion;
}

export const pose = (): Pose => ({ centre: new Vector3(), attitude: new Quaternion() });
export const copyPose = ({ centre, attitude }: Pose): Pose => ({ centre: centre.clone(), attitude: attitude.clone() });

/**
 * One planned move between two poses on a tree. The whole path is known from the
 * start, so the paws can be sent ahead to where the body is going to be.
 */
export interface TreeMove {
  readonly kind: TreeMoveKind;
  /** The limb it ends on. */
  readonly limb: Limb;
  readonly seconds: number;
  /** Writes the pose at a moment from 0 to 1. */
  at(progress: number, out: Pose): void;
}

const FORWARD = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);
const point = new Vector3();
const turn = new Quaternion();

/** Zero speed and zero change of speed at both ends. */
const gentle = (t: number): number => MathUtils.smootherstep(t, 0, 1);

/**
 * Swings the body half way round about the bark's outward direction.
 * @param side 1 to turn to its own left, -1 to its right.
 * @param pivot how far behind the middle the still point is.
 */
export function spin(kind: TreeMoveKind, limb: Limb, seconds: number, from: Pose, to: Pose, side: number, pivot: number): TreeMove {
  const behind = ({ centre, attitude }: Pose): Vector3 => point.copy(FORWARD).applyQuaternion(attitude).multiplyScalar(-pivot).add(centre).clone();
  const [start, end] = [behind(from), behind(to)];
  const first = from.attitude.clone();
  const last = to.attitude.clone().multiply(turn.setFromAxisAngle(UP, -Math.PI * side));
  if (first.dot(last) < 0) last.set(-last.x, -last.y, -last.z, -last.w);
  return {
    kind, limb, seconds,
    at(progress, { centre, attitude }) {
      const s = gentle(progress);
      attitude.slerpQuaternions(first, last, s).multiply(turn.setFromAxisAngle(UP, Math.PI * side * s));
      centre.lerpVectors(start, end, s).add(point.copy(FORWARD).applyQuaternion(attitude).multiplyScalar(pivot));
    },
  };
}

export interface GlideOptions {
  readonly velocity: Vector3;
  readonly endVelocity?: Vector3;
  /** Pushed this far off the straight path half way. */
  readonly bulge?: Vector3;
  /** Seconds in which upward or downward speed is soaked up, when that is quicker than the move. */
  readonly absorb?: number;
  /** Part of the move in which the body turns. */
  readonly turning?: readonly [number, number];
}

/** A smooth curve that leaves at the speed it arrived with. */
export function glide(kind: TreeMoveKind, limb: Limb, seconds: number, from: Pose, to: Pose, options: GlideOptions): TreeMove {
  const { velocity, endVelocity, bulge, absorb = seconds, turning = [0, 1] } = options;
  const [a, b] = [copyPose(from), copyPose(to)];
  const v0 = velocity.clone().multiplyScalar(seconds).setY(0);
  const v1 = (endVelocity ?? new Vector3()).clone().multiplyScalar(seconds);
  const velocityY = velocity.y;
  const push = (bulge ?? new Vector3()).clone();
  return {
    kind, limb, seconds,
    at(t, { centre, attitude }) {
      const rest = 1 - t;
      const soaked = Math.min((t * seconds) / absorb, 1);
      centre.copy(a.centre).multiplyScalar(rest * rest * (1 + 2 * t))
        .addScaledVector(v0, t * rest * rest)
        .addScaledVector(b.centre, t * t * (3 - 2 * t))
        .addScaledVector(v1, -t * t * rest)
        .addScaledVector(UP, velocityY * absorb * soaked * (1 - soaked) ** 2)
        .addScaledVector(push, 16 * t * t * rest * rest);
      attitude.slerpQuaternions(a.attitude, b.attitude, MathUtils.smootherstep(t, turning[0], turning[1]));
    },
  };
}
