import { BufferGeometry, Float32BufferAttribute, MathUtils, Uint32BufferAttribute } from 'three';
import { cragConfig as config } from '../data/rocks';
import { groundHeight } from './layout';

const { lerp, smoothstep } = MathUtils;
const ROUND = Math.PI * 2;
const { around, up, cap, height: TOP } = config;

const lattice = Float32Array.from({ length: 4096 }, (_, i) => MathUtils.seededRandom(i + 1));

/** Smooth noise, 0 to 1, that repeats every `period` across. */
function noise(u: number, v: number, period: number, salt: number): number {
  const at = (x: number, y: number): number => lattice[((((x % period) + period) % period) + (y + 500) * 61 + salt * 977) & 4095] as number;
  const [x, y] = [Math.floor(u), Math.floor(v)];
  const [fx, fy] = [smoothstep(u - x, 0, 1), smoothstep(v - y, 0, 1)];
  return lerp(lerp(at(x, y), at(x + 1, y), fx), lerp(at(x, y + 1), at(x + 1, y + 1), fx), fy);
}

/** Distance from the middle to the face, by direction (0 to 1 round) and height above the foot. */
function face(u: number, y: number): number {
  const h = y / TOP;
  let r = config.radius + config.spread * Math.max(1 - h, 0) ** 1.6 + config.wander * (noise(u * 5, h * 1.2, 5, 1) - 0.5) + 0.9 * (noise(u * 13, h * 2.2, 13, 2) - 0.5);
  // Beds of rock, each set back from the one below, with a worn lip.
  const { height, back, lip } = config.bed;
  const bent = y + 1.1 * (noise(u * 6, 0, 6, 3) - 0.5) + 0.35 * (noise(u * 17, 1, 17, 4) - 0.5);
  const [bed, f] = [Math.floor(bent / height), bent / height - Math.floor(bent / height)];
  const deep = 0.25 + 0.75 * noise(u * 8, bed * 3.1, 8, 5);
  r -= (bed + smoothstep(f, 0, 0.16)) * back;
  r += lip * deep * smoothstep(f, 0.55, 0.9) * (1 - smoothstep(f, 0.93, 1) * 0.4);
  // Some are set back further.
  for (let k = 1; k <= bed; k++) r -= config.shelf * smoothstep(noise(u * 4, k * 7.7, 4, 21), 0.52, 0.66) * (k === bed ? smoothstep(f, 0, 0.1) : 1);
  // Tall clefts, then cracks.
  const cleft = Math.abs(noise(u * 22, bed * 0.9 + f * 0.25, 22, 6) - 0.5) * 2;
  r -= 0.55 * (1 - smoothstep(cleft, 0, 0.16)) * (0.4 + 0.6 * deep);
  const wind = 0.8 * noise(u * 40, y * 1.1, 40, 12);
  const [tall, flat] = [Math.abs(noise(u * 46 + wind, y * 0.55 + wind, 46, 13) - 0.5) * 2, Math.abs(noise(u * 30, y * 1.9 + wind * 1.5, 30, 14) - 0.5) * 2];
  r -= 0.13 * (1 - smoothstep(tall, 0, 0.12)) + 0.1 * (1 - smoothstep(flat, 0, 0.13));
  // Broken faces that step in and out, and grain.
  r += 0.26 * (Math.floor(noise(u * 26, y * 0.9, 26, 15) * 7) / 7 - 0.5);
  return r + 0.12 * (noise(u * 90, y * 2.2, 90, 7) - 0.5) + 0.075 * (noise(u * 260, y * 7, 260, 8) - 0.5) + 0.04 * (noise(u * 600, y * 15, 600, 16) - 0.5);
}

export interface Crag {
  /** Everything that is drawn. */
  readonly fine: BufferGeometry;
  /** Every other point of it: solid, climbed, and drawn from far off or on lighter settings. */
  readonly plain: BufferGeometry;
  /** Height of its foot, under the ground. */
  readonly foot: number;
}

let made: Crag | null = null;

/** The crag. Made once, as drawing, collision and climbing all use the same points. */
export function createCrag(): Crag {
  if (made) return made;
  const { x, z } = config;
  const foot = groundHeight(x, z) - config.sunk;
  const rows = up + cap;
  const positions = new Float32Array((around + 1) * (rows + 1) * 3);
  const rim = (u: number): number => TOP + 0.5 * (noise(u * 7, 0, 7, 9) - 0.5);
  for (let i = 0; i <= around; i++) {
    const u = (i % around) / around;
    const [sin, cos, edge, top] = [Math.sin(u * ROUND), Math.cos(u * ROUND), rim(u), face(u, TOP)];
    for (let j = 0; j <= rows; j++) {
      let y = (j / up) * edge;
      let r: number;
      if (j <= up) r = face(u, y) - (j > up - 5 ? 0.006 * (j - up + 5) ** 2 : 0);
      else {
        // A low mossy dome.
        const k = 1 - (j - up) / cap;
        r = top * k;
        y = lerp(TOP, edge, k) + 0.55 * smoothstep(1 - k, 0, 0.5) + 0.28 * (noise(sin * r * 0.6 + 50, cos * r * 0.6 + 50, 999, 11) - 0.5) * smoothstep(1 - k, 0, 0.2);
      }
      positions.set([x + sin * r, foot + y, z + cos * r], (j * (around + 1) + i) * 3);
    }
  }
  return (made = { fine: skin(positions, 1), plain: skin(positions, 2), foot });
}

/** Joins every `step`th point into a surface. */
function skin(all: Float32Array, step: number): BufferGeometry {
  const [wide, tall] = [around / step, (up + cap) / step];
  const positions = step === 1 ? all : new Float32Array((wide + 1) * (tall + 1) * 3);
  if (step > 1) {
    for (let j = 0; j <= tall; j++) for (let i = 0; i <= wide; i++) {
      const from = (j * step * (around + 1) + i * step) * 3;
      positions.set(all.subarray(from, from + 3), (j * (wide + 1) + i) * 3);
    }
  }
  const index = new Uint32Array(wide * tall * 6);
  for (let j = 0, n = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const [p, q] = [j * (wide + 1) + i, (j + 1) * (wide + 1) + i];
    for (const corner of [p, p + 1, q, p + 1, q + 1, q]) index[n++] = corner;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(new Uint32BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  // The two edges of the seam are one place.
  const normal = geometry.getAttribute('normal');
  for (let j = 0; j <= tall; j++) {
    const [a, b] = [j * (wide + 1), j * (wide + 1) + wide];
    const sum = [normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)] as const;
    const size = Math.hypot(...sum) || 1;
    for (const end of [a, b]) normal.setXYZ(end, sum[0] / size, sum[1] / size, sum[2] / size);
  }
  return geometry;
}
