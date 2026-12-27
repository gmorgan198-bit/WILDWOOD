import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { Coat } from '../data/wildlife';

/** One animal as the drawing sees it. */
export interface Animal {
  readonly at: Vector3;
  readonly turn: Quaternion;
  /** Four numbers for its shape to bend by. What they mean depends on the kind. */
  readonly pose: [number, number, number, number];
  readonly coat: Coat;
  readonly size: number;
  /** 0 to 1 as it arrives, so none is ever seen to appear. */
  grown: number;
  /** Near enough to move and be drawn. */
  awake: boolean;
}

/** The creature, as the animals notice it. */
export interface Watcher {
  readonly position: Vector3;
  /** 0 creeping to 1 sprinting. */
  alarm: number;
}

const UP = new Vector3(0, 1, 0);
const [side, up, ahead] = [new Vector3(), new Vector3(), new Vector3()];
const basis = new Matrix4();

/** An animal that can move house when the creature has left it behind. */
export interface Dweller extends Animal {
  update(watcher: Watcher, seconds: number): void;
  /** Tries to find a home near a point. False if there is no good place there. */
  settle(x: number, z: number): boolean;
}

/** Faces along `forward`, with its back as near `above` as that allows. */
export function face(out: Quaternion, forward: Vector3, above = UP): Quaternion {
  ahead.copy(forward).normalize();
  side.crossVectors(above, ahead);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  up.crossVectors(ahead, side.normalize());
  return out.setFromRotationMatrix(basis.makeBasis(side, up, ahead));
}

export const between = (random: () => number, [low, high]: readonly [number, number]): number => MathUtils.lerp(low, high, random());

export const pick = <T>(random: () => number, from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;

/** How much of a gap closes in this time, the same at any frame rate. */
export const ease = (rate: number, seconds: number): number => 1 - Math.exp(-rate * seconds);
