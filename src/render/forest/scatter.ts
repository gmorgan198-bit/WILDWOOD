import { type BufferGeometry, Color, DynamicDrawUsage, type Frustum, InstancedMesh, type Material, type Matrix4, Sphere, Vector3 } from 'three';

export interface Planted { matrix: Matrix4; colour?: Color }
interface Cell { first: number; count: number; sphere: Sphere }

/**
 * Many copies of one thing in one draw call. The world is divided into squares, and only those in
 * view and between two distances are drawn. Nothing is sent to the graphics chip until that changes.
 */
export class Scatter {
  readonly mesh: InstancedMesh;
  private readonly cells: Cell[] = [];
  private readonly matrices: Float32Array;
  private readonly colours: Float32Array;
  private shown = '';

  /** @param size of each square. @param height and spread around the things in it. */
  constructor(geometry: BufferGeometry, material: Material, things: readonly Planted[], size: number, height: number, spread: number) {
    const squares = new Map<string, Planted[]>();
    const at = new Vector3();
    for (const thing of things) {
      at.setFromMatrixPosition(thing.matrix);
      const key = `${Math.floor(at.x / size)},${Math.floor(at.z / size)}`;
      const square = squares.get(key);
      if (square) square.push(thing);
      else squares.set(key, [thing]);
    }
    this.matrices = new Float32Array(things.length * 16);
    this.colours = new Float32Array(things.length * 3);
    this.mesh = new InstancedMesh(geometry, material, Math.max(things.length, 1));
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, new Color(1, 1, 1));
    const white = new Color(1, 1, 1);
    let next = 0;
    for (const square of squares.values()) {
      const cell: Cell = { first: next, count: square.length, sphere: new Sphere() };
      const points: Vector3[] = [];
      for (const { matrix, colour } of square) {
        matrix.toArray(this.matrices, next * 16);
        (colour ?? white).toArray(this.colours, next * 3);
        at.setFromMatrixPosition(matrix);
        points.push(at.clone(), at.clone().setY(at.y + height));
        next++;
      }
      cell.sphere.setFromPoints(points).radius += spread;
      this.cells.push(cell);
    }
    this.mesh.count = 0;
  }

  /** Shows squares in view whose middle is between two distances. No frustum shows all round. */
  update(eye: Vector3, frustum: Frustum | null, near: number, far: number, share = 1): void {
    const seen = this.cells.filter(({ sphere }) => {
      const away = Math.hypot(sphere.center.x - eye.x, sphere.center.z - eye.z);
      return away >= near && away < far && (!frustum || frustum.intersectsSphere(sphere));
    });
    const now = `${share}|${seen.map(({ first }) => first).join()}`;
    if (now === this.shown) {
      this.mesh.visible = this.mesh.count > 0;
      return;
    }
    this.shown = now;
    const matrix = this.mesh.instanceMatrix;
    const colour = this.mesh.instanceColor;
    let count = 0;
    for (const cell of seen) {
      const take = Math.ceil(cell.count * share);
      matrix.array.set(this.matrices.subarray(cell.first * 16, (cell.first + take) * 16), count * 16);
      colour?.array.set(this.colours.subarray(cell.first * 3, (cell.first + take) * 3), count * 3);
      count += take;
    }
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    for (const [attribute, width] of [[matrix, 16], [colour, 3]] as const) {
      if (!attribute) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * width);
      attribute.needsUpdate = true;
    }
  }
}
