import { Box3, type BufferGeometry, Color, DynamicDrawUsage, type Frustum, InstancedBufferAttribute, InstancedMesh, type Material, type Matrix4, Sphere, Vector3 } from 'three';

export interface Planted { matrix: Matrix4; colour?: Color }
interface Cell { id: number; count: number; matrices: Float32Array; colours: Float32Array; sphere: Sphere }
/** Things planted together, such as those in one piece of the world. `sphere` is round them all. */
interface Bed { cells: Cell[]; sphere: Sphere }

const WHITE = new Color(1, 1, 1);

/**
 * Many copies of one thing in one draw call. The world is divided into squares, and only those in
 * view and between two distances are drawn. Nothing is sent to the graphics chip until that changes.
 */
export class Scatter {
  readonly mesh: InstancedMesh;
  private readonly beds = new Set<Bed>();
  private room: number;
  private made = 0;
  private shown = '';
  /** How many of those drawn, from the first, are where they can cast a shadow that is seen. */
  private casting = 0;

  /** @param size of each square. @param height and spread around the things in it. */
  constructor(geometry: BufferGeometry, material: Material, things: readonly Planted[], private readonly size: number, private readonly height: number, private readonly spread: number) {
    this.room = Math.max(things.length, 64);
    this.mesh = new InstancedMesh(geometry, material, this.room);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, WHITE);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    // The shadow picture covers only a little of what is in view.
    let all = 0;
    this.mesh.onBeforeShadow = () => {
      all = this.mesh.count;
      this.mesh.count = this.casting;
    };
    this.mesh.onAfterShadow = () => {
      this.mesh.count = all;
    };
    this.add(things);
  }

  /** Plants more. What it returns takes them away again. */
  add(things: readonly Planted[]): () => void {
    if (!things.length) return () => {};
    const { size, height, spread } = this;
    const squares = new Map<string, Planted[]>();
    const at = new Vector3();
    for (const thing of things) {
      at.setFromMatrixPosition(thing.matrix);
      const key = `${Math.floor(at.x / size)},${Math.floor(at.z / size)}`;
      const square = squares.get(key);
      if (square) square.push(thing);
      else squares.set(key, [thing]);
    }
    const every: Vector3[] = [];
    const cells = [...squares.values()].map((square): Cell => {
      const cell: Cell = { id: this.made++, count: square.length, matrices: new Float32Array(square.length * 16), colours: new Float32Array(square.length * 3), sphere: new Sphere() };
      const box = new Box3();
      square.forEach(({ matrix, colour }, i) => {
        matrix.toArray(cell.matrices, i * 16);
        (colour ?? WHITE).toArray(cell.colours, i * 3);
        box.expandByPoint(at.setFromMatrixPosition(matrix));
        at.y += height;
        box.expandByPoint(at);
      });
      box.getCenter(cell.sphere.center);
      let far = 0;
      for (const { matrix } of square) {
        at.setFromMatrixPosition(matrix);
        far = Math.max(far, cell.sphere.center.distanceToSquared(at));
        at.y += height;
        far = Math.max(far, cell.sphere.center.distanceToSquared(at));
      }
      cell.sphere.radius = Math.sqrt(far) + spread;
      every.push(cell.sphere.center);
      return cell;
    });
    const bed: Bed = { cells, sphere: new Sphere().setFromPoints(every) };
    this.beds.add(bed);
    return () => {
      this.beds.delete(bed);
    };
  }

  /** Shows squares in view whose middle is between two distances. No frustum shows all round. `casts` tells whether what is in a sphere can cast a shadow that is seen. */
  update(eye: Vector3, frustum: Frustum | null, near: number, far: number, share = 1, casts: ((sphere: Sphere) => boolean) | null = null): void {
    const [first, rest]: [Cell[], Cell[]] = [[], []];
    let [now, count] = [`${share}|`, 0];
    for (const { cells, sphere: { center, radius } } of this.beds) {
      if (Math.hypot(center.x - eye.x, center.z - eye.z) - radius >= far) continue;
      for (const cell of cells) {
        const away = Math.hypot(cell.sphere.center.x - eye.x, cell.sphere.center.z - eye.z);
        if (away < near || away >= far || (frustum && !frustum.intersectsSphere(cell.sphere))) continue;
        (!this.mesh.castShadow || !casts || casts(cell.sphere) ? first : rest).push(cell);
        count += Math.ceil(cell.count * share);
      }
    }
    for (const cell of first) now += `${cell.id},`;
    now += '|';
    for (const cell of rest) now += `${cell.id},`;
    if (now === this.shown) {
      this.mesh.visible = this.mesh.count > 0;
      return;
    }
    this.shown = now;
    if (count > this.room) this.grow(Math.ceil(count * 1.4));
    const matrix = this.mesh.instanceMatrix;
    const colour = this.mesh.instanceColor;
    count = 0;
    this.casting = 0;
    for (const cell of [...first, ...rest]) {
      const take = Math.ceil(cell.count * share);
      matrix.array.set(take === cell.count ? cell.matrices : cell.matrices.subarray(0, take * 16), count * 16);
      colour?.array.set(take === cell.count ? cell.colours : cell.colours.subarray(0, take * 3), count * 3);
      count += take;
      if (cell === first[first.length - 1]) this.casting = count;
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

  /** Makes room for more at once than ever before. */
  private grow(room: number): void {
    const { mesh } = this;
    mesh.dispose(); // Gives back the old room. The mesh itself carries on.
    this.room = room;
    mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(room * 16), 16).setUsage(DynamicDrawUsage) as typeof mesh.instanceMatrix;
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3);
  }
}
