import { type BufferAttribute, MathUtils, type SkinnedMesh, Vector3 } from 'three';
import { fromHead } from './headSpace';

const ROUNDS = 14;
const { smoothstep } = MathUtils;

/**
 * The model has points on its cheeks, chest and crest that stood in for tufts of fur. With real fur
 * over them they look like thorns, so they are smoothed away. Bones and weights stay as they are.
 */
export function trim(skin: SkinnedMesh): void {
  const position = skin.geometry.attributes.position as BufferAttribute;
  const normal = skin.geometry.attributes.normal as BufferAttribute;
  const index = skin.geometry.index as BufferAttribute;
  // Points are doubled along the seams of the texture. Doubles have to move as one.
  const known = new Map<string, number>(), same = new Uint32Array(position.count);
  const points: Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    const key = `${p.x.toFixed(6)} ${p.y.toFixed(6)} ${p.z.toFixed(6)}`;
    let at = known.get(key);
    if (at === undefined) {
      known.set(key, at = points.length);
      points.push(p);
    }
    same[i] = at;
  }
  const amount = points.map(thorny);
  const beside = points.map(() => new Set<number>());
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => same[index.getX(i + k)] as number);
    for (const a of corners) if ((amount[a] as number) > 0) for (const b of corners) if (a !== b) beside[a]?.add(b);
  }
  const moving = amount.flatMap((share, i) => (share > 0 ? [i] : []));
  for (let round = 0; round < ROUNDS; round++) {
    const next = moving.map((i) => {
      const middle = new Vector3();
      const near = beside[i] as Set<number>;
      for (const other of near) middle.add(points[other] as Vector3);
      return near.size ? middle.divideScalar(near.size) : middle.copy(points[i] as Vector3);
    });
    moving.forEach((i, k) => (points[i] as Vector3).lerp(next[k] as Vector3, (amount[i] as number) * 0.7));
  }

  const facing = points.map(() => new Vector3());
  const [ab, ac] = [new Vector3(), new Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => same[index.getX(i + k)] as number) as [number, number, number];
    const from = points[a] as Vector3;
    ab.subVectors(points[b] as Vector3, from).cross(ac.subVectors(points[c] as Vector3, from));
    for (const corner of [a, b, c]) facing[corner]?.add(ab);
  }
  const n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const at = same[i] as number, share = amount[at] as number;
    if (share === 0) continue;
    const p = points[at] as Vector3;
    position.setXYZ(i, p.x, p.y, p.z);
    n.fromBufferAttribute(normal, i).lerp((facing[at] as Vector3).normalize(), share).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

const local = new Vector3();

/** 1 where the points are, fading to 0 round them. */
function thorny(p: Vector3): number {
  const { x, y, z } = fromHead(p, local);
  const side = Math.abs(x);
  const cheek = smoothstep(side, 0.036, 0.046) * smoothstep(-z, -0.004, 0.008) * (1 - smoothstep(-z, 0.05, 0.07)) * (1 - smoothstep(y, 0.002, 0.012)) * smoothstep(y, -0.075, -0.065);
  const chest = smoothstep(p.z, 0.15, 0.17) * (1 - smoothstep(p.z, 0.235, 0.255)) * smoothstep(p.y, 0.19, 0.2) * (1 - smoothstep(p.y, 0.275, 0.29)) * (1 - smoothstep(side, 0.055, 0.065));
  const crest = (1 - smoothstep(side, 0.01, 0.016)) * smoothstep(p.y, 0.33, 0.342) * (1 - smoothstep(z, 0, 0.02));
  return Math.max(cheek, chest, crest);
}
