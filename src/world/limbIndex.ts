import { Vector3 } from 'three';
import { type Limb, limbPoint } from './limb';

const CELL = 2;
/** Furthest anything may ask about. Limbs are filed in every cell this close to them. */
const REACH = 1.2;
const NONE: readonly Limb[] = [];

/** Where a branch leaves its trunk. */
export interface Junction {
  readonly trunk: Limb;
  readonly branch: Limb;
  /** Distance along the branch at which its top comes out of the trunk's bark. */
  readonly exit: number;
  /** Top of the bark there. */
  readonly top: Vector3;
  /** Level direction out from the trunk. */
  readonly out: Vector3;
}

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;

/** Finds the few limbs near a point without looking at the rest of the forest. */
export class LimbIndex {
  junctions: readonly Junction[];
  private readonly cells = new Map<string, Limb[]>();

  constructor(readonly limbs: readonly Limb[]) {
    this.junctions = junctionsOf(limbs);
    for (const limb of limbs) this.add(limb);
  }

  /** Files a whole tree, with the places where its branches leave its trunk. */
  addTree(limbs: readonly Limb[]): void {
    this.junctions = [...this.junctions, ...junctionsOf(limbs)];
    for (const limb of limbs) this.add(limb);
  }

  removeTree(limbs: readonly Limb[]): void {
    this.junctions = this.junctions.filter(({ branch }) => !limbs.includes(branch));
    for (const limb of limbs) this.remove(limb);
  }

  /** Files a trunk without branches. */
  add(limb: Limb): void {
    if (limb.data.climbable) eachCell(limb, (cell) => this.file(cell, limb));
  }

  remove(limb: Limb): void {
    if (!limb.data.climbable) return;
    eachCell(limb, (cell) => {
      const left = this.cells.get(cell)?.filter((other) => other !== limb);
      if (left?.length) this.cells.set(cell, left);
      else this.cells.delete(cell);
    });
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

function junctionsOf(limbs: readonly Limb[]): Junction[] {
  return limbs.flatMap((branch) => (branch.data.kind === 'branch' && branch.data.climbable ? findJunction(branch, limbs) ?? [] : []));
}

function eachCell({ samples }: Limb, visit: (cell: string) => void): void {
  for (const { centre: { x, y, z }, radius } of samples) {
    const reach = radius + REACH;
    const range = (at: number): [number, number] => [Math.floor((at - reach) / CELL), Math.floor((at + reach) / CELL)];
    const [[x0, x1], [y0, y1], [z0, z1]] = [range(x), range(y), range(z)];
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k = z0; k <= z1; k++) visit(key(i, j, k));
  }
}

function findJunction(branch: Limb, limbs: readonly Limb[]): Junction | null {
  const here = limbPoint();
  const [bark, away, top] = [new Vector3(), new Vector3(), new Vector3()];
  branch.at(0, here);
  const trunk = limbs.find((limb) => limb.data.kind === 'trunk' && limb.surface(here.centre, bark, away) < 0);
  if (!trunk) return null;
  let exit = 0;
  do {
    exit += 0.01;
    branch.at(exit, here);
    top.copy(here.centre).setY(here.centre.y + here.radius);
  } while (exit < branch.climbEnd && trunk.surface(top, bark, away) < 0);
  return { trunk, branch, exit, top, out: here.axis.clone().setY(0).normalize() };
}
