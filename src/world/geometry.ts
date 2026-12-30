import { BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from 'three';
import type { Limb } from './limb';
import { lakeLevel } from './lake';
import { worldConfig } from '../data/world';
import { GROUND_SEGMENTS, GROUND_SIZE, groundHeight, rollingHeight } from './layout';
import { shapeGround, waterLevel } from './river';

/** How many times finer the ground is along the river. */
const FINE = 4;

/** Geometry used for both drawing and collision. */
export function createGroundGeometry(river = true): BufferGeometry {
  const shape = river ? shapeGround : (_x: number, _z: number, height: number): number => height;
  const cell = GROUND_SIZE / GROUND_SEGMENTS;
  const half = GROUND_SIZE / 2;
  const row = GROUND_SEGMENTS + 1;
  const at = (i: number): number => Math.fround(i * cell - half);
  const rolling = Float32Array.from({ length: row * row }, (_, i) => rollingHeight(at(i % row), at(Math.floor(i / row))));
  /** The rolling ground as flat triangles, so finer ground joins it without a seam. */
  const flat = (ix: number, iz: number, u: number, v: number): number => {
    const corner = (x: number, z: number): number => rolling[(iz + z) * row + ix + x] ?? 0;
    const [side, front] = [corner(1, 0), corner(0, 1)];
    if (u + v <= 1) return corner(0, 0) + u * (side - corner(0, 0)) + v * (front - corner(0, 0));
    return corner(1, 1) + (1 - u) * (front - corner(1, 1)) + (1 - v) * (side - corner(1, 1));
  };

  const positions: number[] = [];
  const levels: number[] = [];
  const index: number[] = [];
  const known = new Map<number, number>();
  /** Points are shared, on a grid as fine as the finest part. */
  const point = (fx: number, fz: number): number => {
    const key = fz * (GROUND_SEGMENTS * FINE + 1) + fx;
    let found = known.get(key);
    if (found !== undefined) return found;
    const ix = Math.min(Math.floor(fx / FINE), GROUND_SEGMENTS - 1);
    const iz = Math.min(Math.floor(fz / FINE), GROUND_SEGMENTS - 1);
    const [x, z] = [Math.fround((fx * cell) / FINE - half), Math.fround((fz * cell) / FINE - half)];
    found = positions.length / 3;
    const height = shape(x, z, flat(ix, iz, fx / FINE - ix, fz / FINE - iz));
    positions.push(x, height, z);
    levels.push(river ? waterLevel(x, z, height) : height - 0.6);
    known.set(key, found);
    return found;
  };
  /** Only the cells the river changes are split up. */
  const shaped = (ix: number, iz: number): boolean => {
    for (let k = 0; k <= FINE; k++) {
      for (let m = 0; m <= FINE; m++) {
        const height = flat(ix, iz, m / FINE, k / FINE);
        if (shape(at(ix) + (m * cell) / FINE, at(iz) + (k * cell) / FINE, height) !== height) return true;
      }
    }
    return false;
  };
  const split = Array.from({ length: GROUND_SEGMENTS ** 2 }, (_, i) => shaped(i % GROUND_SEGMENTS, Math.floor(i / GROUND_SEGMENTS)));
  const isSplit = (ix: number, iz: number): boolean => ix >= 0 && ix < GROUND_SEGMENTS && split[iz * GROUND_SEGMENTS + ix] === true;
  for (let iz = 0; iz < GROUND_SEGMENTS; iz++) {
    for (let ix = 0; ix < GROUND_SEGMENTS; ix++) {
      const size = isSplit(ix, iz) ? 1 : FINE;
      const beside = [isSplit(ix - 1, iz), isSplit(ix, iz + 1), isSplit(ix + 1, iz), isSplit(ix, iz - 1)];
      if (size === FINE && beside.includes(true)) {
        // Fan out from the middle to meet every point of a finer neighbour, or pinholes show.
        // The middle is on the fold between the two flat triangles, so the shape is the same.
        const [x, z] = [ix * FINE, iz * FINE];
        const corners: [number, number][] = [[x, z], [x, z + FINE], [x + FINE, z + FINE], [x + FINE, z]];
        const middle = point(x + FINE / 2, z + FINE / 2);
        corners.forEach(([fx, fz], side) => {
          const [tx, tz] = corners[(side + 1) % 4] as [number, number];
          const stops = beside[side] ? FINE : 1;
          for (let k = 0; k < stops; k++) {
            const edge = (part: number): number => point(fx + ((tx - fx) * part) / stops, fz + ((tz - fz) * part) / stops);
            index.push(middle, edge(k), edge(k + 1));
          }
        });
        continue;
      }
      for (let fz = iz * FINE; fz < (iz + 1) * FINE; fz += size) {
        for (let fx = ix * FINE; fx < (ix + 1) * FINE; fx += size) {
          const [a, b, c, d] = [point(fx, fz), point(fx, fz + size), point(fx + size, fz + size), point(fx + size, fz)];
          index.push(a, b, d, b, c, d);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('level', new Float32BufferAttribute(levels, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** One square of the ground beyond the first wood, on the same grid as the ground above, so they meet without a seam. */
export function createPieceGeometry(ix: number, iz: number): BufferGeometry {
  const cell = GROUND_SIZE / GROUND_SEGMENTS;
  const across = worldConfig.piece / cell;
  const row = across + 1;
  const at = (n: number): number => Math.fround(n * cell);
  // One more all round, so that the light falls the same on both sides of a join.
  const heights = Float32Array.from({ length: (row + 2) ** 2 }, (_, i) => groundHeight(at(ix * across + (i % (row + 2)) - 1), at(iz * across + Math.floor(i / (row + 2)) - 1)));
  const height = (i: number, k: number): number => heights[(k + 1) * (row + 2) + i + 1] as number;
  const [positions, normals, levels, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const normal = new Vector3();
  for (let k = 0; k < row; k++) {
    for (let i = 0; i < row; i++) {
      positions.push(at(ix * across + i), height(i, k), at(iz * across + k));
      normals.push(...normal.set(height(i - 1, k) - height(i + 1, k), cell * 2, height(i, k - 1) - height(i, k + 1)).normalize().toArray());
      levels.push(lakeLevel(at(ix * across + i), at(iz * across + k), height(i, k)));
      if (i === across || k === across) continue;
      const a = k * row + i;
      index.push(a, a + row, a + 1, a + row, a + row + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('level', new Float32BufferAttribute(levels, 1));
  geometry.setIndex(index);
  return geometry;
}

/** The ground beyond the first wood exactly as it is drawn, in flat triangles. */
export function drawnHeight(x: number, z: number): number {
  const cell = GROUND_SIZE / GROUND_SEGMENTS;
  const [ix, iz] = [Math.floor(x / cell), Math.floor(z / cell)];
  const [u, v] = [x / cell - ix, z / cell - iz];
  const [side, front] = [groundHeight((ix + 1) * cell, iz * cell), groundHeight(ix * cell, (iz + 1) * cell)];
  if (u + v <= 1) {
    const corner = groundHeight(ix * cell, iz * cell);
    return corner + u * (side - corner) + v * (front - corner);
  }
  const corner = groundHeight((ix + 1) * cell, (iz + 1) * cell);
  return corner + (1 - u) * (front - corner) + (1 - v) * (side - corner);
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
    // Ridges stay about as wide on a great trunk as on a twig.
    const girth = (samples[samples.length >> 2] as { radius: number }).radius;
    const [around, tall] = girth > 0.5 ? [Math.round(girth * 5.5), 3.2] : [2, 1.4];
    samples.forEach((sample, row) => {
      const ring = rings[row] as Vector3[];
      for (let i = 0; i <= BARK_SIDES; i++) {
        const point = ring[i % BARK_SIDES] as Vector3;
        positions.push(...point.toArray());
        normals.push(...point.clone().sub(sample.centre).normalize().toArray());
        uvs.push((i / BARK_SIDES) * around, ((row / (samples.length - 1)) * length) / tall);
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
