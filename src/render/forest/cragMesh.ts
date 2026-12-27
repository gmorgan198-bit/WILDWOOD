import { Box3, BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, type MeshStandardMaterial, Sphere, Vector3 } from 'three';
import { cragConfig as config } from '../../data/rocks';
import { createCrag } from '../../world/crag';
import { seededRandom } from '../../world/layout';
import type { Planted } from './scatter';

/** Pieces round the crag, so that what is out of view is left out. */
const PIECES = 10;

/** The crag as it is drawn: every point of it near by, and every other one from further off. */
export class CragMesh {
  readonly node = new Group();
  private readonly fine: Group;
  private readonly plain: Group;

  constructor(stone: MeshStandardMaterial) {
    // The forest's own stone, a little darker.
    const material = stone.clone();
    material.onBeforeCompile = stone.onBeforeCompile;
    material.customProgramCacheKey = stone.customProgramCacheKey;
    material.color.set(0x55585a);
    const { fine, plain } = createCrag();
    this.fine = pieces(fine, config.around, material);
    this.plain = pieces(plain, config.around / 2, material);
    this.node.add(this.fine, this.plain);
  }

  /** @param reach how near it must be to be drawn in full. */
  update(eye: Vector3, reach: number): void {
    const near = Math.hypot(eye.x - config.x, eye.z - config.z) < reach;
    this.fine.visible = near;
    this.plain.visible = !near;
  }
}

function pieces(whole: BufferGeometry, around: number, material: MeshStandardMaterial): Group {
  const index = whole.getIndex()?.array as Uint32Array;
  const at = whole.getAttribute('position');
  const [group, point] = [new Group(), new Vector3()];
  const wide = around / PIECES;
  const rows = index.length / 6 / around;
  for (let piece = 0; piece < PIECES; piece++) {
    const part = new Uint32Array(rows * wide * 6);
    for (let row = 0; row < rows; row++) {
      const from = (row * around + piece * wide) * 6;
      part.set(index.subarray(from, from + wide * 6), row * wide * 6);
    }
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(new BufferAttribute(part, 1));
    const box = new Box3();
    for (let i = 0; i < part.length; i += 6) box.expandByPoint(point.fromBufferAttribute(at, part[i] as number));
    geometry.boundingBox = box;
    geometry.boundingSphere = box.getBoundingSphere(new Sphere());
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Ferns on the ledges, and a few on top. */
export function cragFerns(): Planted[] {
  const { plain } = createCrag();
  const [at, normal] = [plain.getAttribute('position'), plain.getAttribute('normal')];
  const random = seededRandom(3);
  const cap = (config.up / 2) * (config.around / 2 + 1);
  const found: Planted[] = [];
  for (let tries = 0; tries < 200000 && found.length < config.ferns; tries++) {
    const i = Math.floor(random() * at.count);
    if (normal.getY(i) < 0.72 || (i > cap && random() > 0.12)) continue;
    const size = (i > cap ? 0.35 : 0.22) + random() * 0.4;
    found.push({
      matrix: new Matrix4().makeRotationY(random() * 7).scale(new Vector3(size, size, size)).setPosition(at.getX(i), at.getY(i) - 0.04, at.getZ(i)),
      colour: new Color().setHSL(0.19 + random() * 0.07, 0.2, 0.62 + random() * 0.3),
    });
  }
  return found;
}
