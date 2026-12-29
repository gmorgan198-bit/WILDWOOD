import { BufferAttribute, BufferGeometry, Color, DoubleSide, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Vine } from './vine';

const RINGS = 61;
const SIDES = 6;
const LEAVES = 13;
const RADIUS = 0.026;
const PER_VINE = RINGS * SIDES + LEAVES * 4;
const CORNERS = ((RINGS - 1) * SIDES + LEAVES) * 6;
/** Most drawn at once, and how near they must be. */
const MOST = 24;
const SEEN = 75;

/** Every vine in one mesh, so all of them cost one draw call. Those near are rebuilt from their points each frame. */
export class VineMesh {
  readonly mesh: Mesh;
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly geometry = new BufferGeometry();
  private readonly centre = new Vector3();
  private readonly next = new Vector3();
  private readonly axis = new Vector3();
  private readonly across = new Vector3();
  private readonly other = new Vector3();

  constructor(private readonly vines: readonly Vine[]) {
    const count = PER_VINE * MOST;
    this.positions = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    const colours = new Float32Array(count * 3);
    const index: number[] = [];
    const [bark, moss, leaf, colour] = [new Color(0x65523b), new Color(0x5d6040), new Color(0x5a6c35), new Color()];
    for (let v = 0; v < MOST; v++) {
      const start = v * PER_VINE;
      for (let ring = 0; ring < RINGS; ring++) {
        for (let side = 0; side < SIDES; side++) {
          const i = start + ring * SIDES + side;
          colour.copy(bark).lerp(moss, 0.5 + 0.5 * Math.sin(ring * 1.7 + side * 1.1)).toArray(colours, i * 3);
          if (ring === RINGS - 1) continue;
          const beside = start + ring * SIDES + ((side + 1) % SIDES);
          index.push(i, beside, i + SIDES, beside, beside + SIDES, i + SIDES);
        }
      }
      for (let k = 0; k < LEAVES; k++) {
        const first = start + RINGS * SIDES + k * 4;
        for (let corner = 0; corner < 4; corner++) colour.copy(leaf).multiplyScalar(0.8 + 0.4 * ((k * 0.37) % 1)).toArray(colours, (first + corner) * 3);
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('normal', new BufferAttribute(this.normals, 3));
    this.geometry.setAttribute('color', new BufferAttribute(colours, 3));
    this.geometry.setIndex(index);
    this.mesh = new Mesh(this.geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  update(alpha: number, eye: Vector3): void {
    let count = 0;
    for (const vine of this.vines) {
      if (count === MOST || Math.hypot(vine.anchor.x - eye.x, vine.anchor.z - eye.z) > SEEN) continue;
      this.shape(vine, count++ * PER_VINE, alpha);
    }
    this.mesh.visible = count > 0;
    this.geometry.setDrawRange(0, count * CORNERS);
    for (const name of ['position', 'normal']) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * PER_VINE * 3);
      attribute.needsUpdate = true;
    }
  }

  private shape(vine: Vine, start: number, alpha: number): void {
    const { centre, next, axis, across, other } = this;
    const gap = vine.length / (RINGS - 1);
    across.set(1, 0, 0);
    vine.drawnAt(0, alpha, centre);
    for (let ring = 0; ring < RINGS; ring++) {
      if (ring < RINGS - 1) axis.subVectors(vine.drawnAt((ring + 1) * gap, alpha, next), centre).normalize();
      // Carried along the vine, so it never twists.
      across.addScaledVector(axis, -across.dot(axis)).normalize();
      other.crossVectors(axis, across);
      const radius = RADIUS * (1.25 - 0.55 * (ring / RINGS)) * (1 + 0.16 * Math.sin(ring * 2.4));
      for (let side = 0; side < SIDES; side++) {
        const angle = (side / SIDES) * Math.PI * 2 + ring * 0.35;
        this.write(start + ring * SIDES + side, centre, across, Math.cos(angle), other, Math.sin(angle), radius);
      }
      centre.copy(next);
    }
    for (let k = 0; k < LEAVES; k++) this.leaf(vine, start + RINGS * SIDES + k * 4, k, alpha);
  }

  private write(i: number, centre: Vector3, across: Vector3, a: number, other: Vector3, b: number, radius: number): void {
    for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) {
      const out = across[axis] * a + other[axis] * b;
      this.normals[i * 3 + k] = out;
      this.positions[i * 3 + k] = centre[axis] + out * radius;
    }
  }

  /** Small leaves by the top and the tip, clear of where the paws go most. */
  private leaf(vine: Vine, first: number, k: number, alpha: number): void {
    const { centre } = this;
    const share = k < 8 ? MathUtils.lerp(0.01, 0.13, k / 7) : MathUtils.lerp(0.96, 1, (k - 8) / 4);
    vine.drawnAt(share * vine.length, alpha, centre);
    const angle = k * 2.4;
    const size = 0.07 + 0.03 * ((k * 0.61) % 1);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const corners = [[0, 0, 0], [0.5, 0.35, 0], [1, 0, -0.5], [0.5, -0.35, 0]] as const;
    corners.forEach(([out, side, drop], corner) => {
      const i = (first + corner) * 3;
      this.positions[i] = centre.x + (c * out - s * side) * size * 1.6;
      this.positions[i + 1] = centre.y + drop * size;
      this.positions[i + 2] = centre.z + (s * out + c * side) * size * 1.6;
      this.normals[i] = c * 0.4;
      this.normals[i + 1] = 0.9;
      this.normals[i + 2] = s * 0.4;
    });
  }
}
