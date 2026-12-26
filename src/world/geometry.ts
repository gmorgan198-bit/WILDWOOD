import { BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, PlaneGeometry, Vector3 } from 'three';
import type { Limb } from './limb';
import { GROUND_SEGMENTS, GROUND_SIZE, groundHeight } from './layout';

/** Geometry used for both drawing and collision. */
export function createGroundGeometry(): PlaneGeometry {
  const geometry = new PlaneGeometry(GROUND_SIZE, GROUND_SIZE, GROUND_SEGMENTS, GROUND_SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    position.setY(i, groundHeight(position.getX(i), position.getZ(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createRockGeometry(): IcosahedronGeometry {
  return new IcosahedronGeometry(0.5, 1);
}

const BARK_SIDES = 20;

/** The corners of a limb's bark at each sample. Carried along the limb, so it never twists. */
export function barkRings({ samples }: Limb): Vector3[][] {
  const across = new Vector3(0.36, 0.08, 0.93);
  const other = new Vector3();
  return samples.map(({ centre, axis, radius }) => {
    if (across.clone().normalize().cross(axis).length() < 0.2) across.set(1, 0.1, 0);
    across.addScaledVector(axis, -across.dot(axis)).normalize();
    other.crossVectors(axis, across);
    return Array.from({ length: BARK_SIDES }, (_, i) => {
      const angle = (i / BARK_SIDES) * Math.PI * 2;
      return centre.clone().addScaledVector(across, Math.cos(angle) * radius).addScaledVector(other, Math.sin(angle) * radius);
    });
  });
}

/** All limbs in one mesh, so a whole grove costs one draw call. */
export function createLimbGeometry(limbs: readonly Limb[]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const limb of limbs) {
    const { samples, length } = limb;
    const first = positions.length / 3;
    const rings = barkRings(limb);
    samples.forEach((sample, row) => {
      const ring = rings[row] as Vector3[];
      for (let i = 0; i <= BARK_SIDES; i++) {
        const point = ring[i % BARK_SIDES] as Vector3;
        positions.push(...point.toArray());
        normals.push(...point.clone().sub(sample.centre).normalize().toArray());
        uvs.push((i / BARK_SIDES) * 2, ((row / (samples.length - 1)) * length) / 1.4);
      }
    });
    const width = BARK_SIDES + 1;
    for (let row = 0; row < samples.length - 1; row++) {
      for (let i = 0; i < BARK_SIDES; i++) {
        const a = first + row * width + i;
        index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}
