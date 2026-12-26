import { type Vector3 } from 'three';
import type { Limb } from './limb';

const CELL = 2;
/** Furthest anything may ask about. Limbs are filed in every cell this close to them. */
const REACH = 1.2;
const NONE: readonly Limb[] = [];

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;

/** Finds the few limbs near a point without looking at the rest of the forest. */
export class LimbIndex {
  private readonly cells = new Map<string, Limb[]>();

  constructor(readonly limbs: readonly Limb[]) {
    for (const limb of limbs) {
      if (!limb.data.climbable) continue;
      for (const { centre: { x, y, z }, radius } of limb.samples) {
        const reach = radius + REACH;
        const range = (at: number): [number, number] => [Math.floor((at - reach) / CELL), Math.floor((at + reach) / CELL)];
        const [[x0, x1], [y0, y1], [z0, z1]] = [range(x), range(y), range(z)];
        for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k = z0; k <= z1; k++) this.file(key(i, j, k), limb);
      }
    }
  }

  near({ x, y, z }: Vector3): readonly Limb[] {
    return this.cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL))) ?? NONE;
  }

  private file(cell: string, limb: Limb): void {
    const held = this.cells.get(cell);
    if (!held) this.cells.set(cell, [limb]);
    else if (!held.includes(limb)) held.push(limb);
  }
}
