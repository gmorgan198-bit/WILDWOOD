import { BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, MathUtils, Quaternion, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRockGeometry } from '../../world/geometry';
import { GIANT_HEIGHT, giantRadius } from '../../world/giant';
import { type Log, seededRandom } from '../../world/layout';
import { SLIM } from '../../world/slim';
import { LEAF, type LeafPart } from './pictures';

const { lerp } = MathUtils;
const UP = new Vector3(0, 1, 0);

/** Collects triangles, then makes a geometry of them. */
class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly shade: number[] = [];
  private readonly flex: number[] = [];
  private readonly index: number[] = [];

  point(at: Vector3, normal: Vector3, u: number, v: number, shade = 1, flex = 0): number {
    this.position.push(at.x, at.y, at.z);
    this.normal.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.shade.push(shade, shade, shade);
    this.flex.push(flex);
    return this.flex.length - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** Joins two rows of points with a strip of squares. */
  strip(a: number, b: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.triangle(a + i, a + i + 1, b + i);
      this.triangle(a + i + 1, b + i + 1, b + i);
    }
  }

  done(leafy: boolean): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    if (leafy) {
      geometry.setAttribute('color', new Float32BufferAttribute(this.shade, 3));
      geometry.setAttribute('flex', new Float32BufferAttribute(this.flex, 1));
    }
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** A great trunk at radius and height 1, with its buttressed foot. */
export function giantTrunk(sides: number, heights: readonly number[]): BufferGeometry {
  const made = new Builder();
  const [at, normal] = [new Vector3(), new Vector3()];
  let climbed = 0;
  heights.forEach((up, row) => {
    if (row) climbed += Math.hypot(up - (heights[row - 1] as number), giantRadius(0.3, up) - giantRadius(0.3, heights[row - 1] as number));
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const out = giantRadius(angle, up);
      const turn = (giantRadius(angle + 0.02, up) - giantRadius(angle - 0.02, up)) / 0.04;
      const lean = (giantRadius(angle, up + 0.05) - giantRadius(angle, Math.max(up - 0.05, 0))) / (Math.max(up, 0.05) === up ? 0.1 : 0.05 + up);
      const [s, c] = [Math.sin(angle), Math.cos(angle)];
      at.set(s * out, up, c * out);
      normal.set(s * out - c * turn, -lean * out, c * out + s * turn).normalize();
      made.point(at, normal, (i / sides) * 5, climbed / 3.4);
    }
  });
  for (let row = 0; row < heights.length - 1; row++) made.strip(row * (sides + 1), (row + 1) * (sides + 1), sides);
  return made.done(false);
}

/** Roots snaking out from the foot of a great tree, half in the ground. */
export function giantRoots(): BufferGeometry {
  const made = new Builder();
  const random = seededRandom(3);
  const [at, normal, along, side] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const [rows, sides] = [9, 6];
  for (let k = 0; k < 7; k++) {
    const angle = (k / 7) * Math.PI * 2 + random() * 0.6;
    const [long, bend, wide, start] = [lerp(1.6, 3.6, random()), (random() - 0.5) * 1.5, lerp(0.1, 0.19, random()), giantRadius(angle, 0) * 0.86];
    const middle = (t: number): Vector3 => {
      const [turn, far] = [angle + bend * t * t + Math.sin(t * 9 + k) * 0.07 * t, start + long * t];
      return new Vector3(Math.sin(turn) * far, 0.1 * (1 - t) ** 2 - 0.02 + Math.sin(t * 8 + k * 2) * 0.025 - t * 0.07, Math.cos(turn) * far);
    };
    let first = -1;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const centre = middle(t);
      along.subVectors(middle(t + 0.04), centre).normalize();
      side.crossVectors(UP, along).normalize();
      const radius = wide * (1.25 - t) * (1 + 0.18 * Math.sin(t * 21 + k));
      const made0 = Array.from({ length: sides + 1 }, (_, i) => {
        // Only the top half and a little more: the rest is buried.
        const turn = lerp(-0.35, Math.PI + 0.35, i / sides);
        normal.copy(side).multiplyScalar(Math.cos(turn)).addScaledVector(UP, Math.sin(turn));
        at.copy(centre).addScaledVector(normal, radius);
        return made.point(at, normal, (i / sides) * 0.6, (t * long) / 2.2);
      })[0] as number;
      if (first >= 0) made.strip(first, made0, sides);
      first = made0;
    }
  }
  return made.done(false);
}

/** A slender trunk at scale 1. */
export function slimTrunk(sides: number): BufferGeometry {
  const made = new Builder();
  const [at, normal] = [new Vector3(), new Vector3()];
  const heights = [-0.3, 0.1, 0.35, 1, 4, 9, SLIM.height];
  heights.forEach((up) => {
    const out = SLIM.radius * (1 - (0.8 * Math.max(up, 0)) / SLIM.height) + 0.1 * Math.exp(-Math.max(up, 0) / 0.22);
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      normal.set(Math.sin(angle), up < 0.4 ? 0.3 : 0, Math.cos(angle)).normalize();
      made.point(at.set(Math.sin(angle) * out, up, Math.cos(angle) * out), normal, (i / sides) * 2, up / 2.6);
    }
  });
  for (let row = 0; row < heights.length - 1; row++) made.strip(row * (sides + 1), (row + 1) * (sides + 1), sides);
  return made.done(false);
}

const corner = (part: LeafPart, u: number, v: number): [number, number] => {
  const [left, top, width, height] = LEAF[part];
  return [left + width * lerp(0.01, 0.99, u), 1 - (top + height * lerp(0.01, 0.99, v))];
};

interface Card {
  part: LeafPart;
  root: Vector3;
  /** Direction it leaves in, how far it reaches and how much of that it droops. */
  yaw: number; pitch: number; long: number; wide: number; droop: number; roll?: number;
  bends: number;
  /** Which edge of the picture is the root. */
  from: 'left' | 'bottom' | 'top';
  /** Light at the root and the tip, and how far the tip blows. */
  shade: [number, number]; flex: number;
}

/** One bent leaf picture. */
function addCard(made: Builder, card: Card): void {
  const out = new Vector3(Math.sin(card.yaw), 0, Math.cos(card.yaw));
  const across = new Vector3(out.z, 0, -out.x).applyQuaternion(new Quaternion().setFromAxisAngle(out, card.roll ?? 0));
  const at = card.root.clone();
  const [normal, along, point] = [new Vector3(), new Vector3(), new Vector3()];
  let before = -1;
  for (let row = 0; row <= card.bends; row++) {
    const t = row / card.bends;
    const pitch = card.pitch - card.droop * t;
    along.copy(out).multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
    normal.crossVectors(along, across).normalize();
    if (normal.y < 0) normal.negate();
    // Leaning towards straight up gives soft, even light over a whole plant.
    normal.lerp(UP, 0.45).normalize();
    const flex = card.flex * t * t;
    const shade = lerp(card.shade[0], card.shade[1], t);
    const first = [-0.5, 0.5].map((s) => {
      const [u, v] = card.from === 'left' ? corner(card.part, t, s + 0.5) : card.from === 'bottom' ? corner(card.part, s + 0.5, 1 - t) : corner(card.part, s + 0.5, t);
      return made.point(point.copy(at).addScaledVector(across, s * card.wide), normal, u, v, shade, flex);
    })[0] as number;
    if (before >= 0) made.strip(before, first, 1);
    before = first;
    at.addScaledVector(along, card.long / card.bends);
  }
}

/** Fronds arching from a crown. */
export function fern(fronds: number, bends: number): BufferGeometry {
  const made = new Builder();
  const random = seededRandom(9);
  for (let i = 0; i < fronds; i++) {
    const inner = i % 3 === 0;
    addCard(made, {
      part: 'frond', from: 'bottom', root: new Vector3(), yaw: (i / fronds) * Math.PI * 2 * (inner ? 1 : 1.03) + random() * 0.4,
      pitch: inner ? 1.35 : lerp(0.85, 1.12, random()), droop: inner ? 1.1 : lerp(1.15, 1.5, random()),
      long: lerp(0.62, 0.82, random()), wide: lerp(0.19, 0.235, random()), roll: (random() - 0.5) * 0.5, bends, shade: [0.3, 1.1], flex: 0.035,
    });
  }
  return made.done(true);
}

/** A tuft of grass: tapering blades that arch over. Coloured from one green spot of the leaf picture. */
export function grass(blades: number): BufferGeometry {
  const made = new Builder();
  const random = seededRandom(15);
  const [at, along, normal] = [new Vector3(), new Vector3(), new Vector3()];
  // On the main stem of the fern, where the picture is solid.
  const [u, v] = [LEAF.frond[0] + LEAF.frond[2] / 2, 0.5];
  for (let i = 0; i < blades; i++) {
    const [yaw, lean, far] = [random() * Math.PI * 2, lerp(0.15, 0.95, random()), Math.sqrt(random()) * 0.13];
    const [long, wide, turn] = [lerp(0.16, 0.34, random()), lerp(0.005, 0.0095, random()), yaw + (random() - 0.5)];
    const [ox, oz] = [Math.sin(i * 2.4) * far, Math.cos(i * 2.4) * far];
    let before = -1;
    for (let row = 0; row <= 3; row++) {
      const t = row / 3;
      const pitch = Math.PI / 2 - lean * (0.35 + t);
      along.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      if (!row) at.set(ox, -0.02, oz);
      else at.addScaledVector(along, long / 3);
      normal.set(Math.sin(yaw), 0.9, Math.cos(yaw)).normalize();
      const [sx, sz, half] = [Math.cos(turn), -Math.sin(turn), wide * (1 - t * t)];
      const [shade, flex] = [lerp(0.35, 1.5, t), 0.05 * t * t];
      if (row === 3) {
        const tip = made.point(at, normal, u, v, shade, flex);
        made.triangle(before, before + 1, tip);
        break;
      }
      const first = made.point(at.clone().add(new Vector3(-sx * half, 0, -sz * half)), normal, u, v, shade, flex);
      made.point(at.clone().add(new Vector3(sx * half, 0, sz * half)), normal, u, v, shade, flex);
      if (before >= 0) made.strip(before, first, 1);
      before = first;
    }
  }
  return made.done(true);
}

/** Shaggy moss on upright bark, hanging from its top edge. Out from the bark is +z. */
export function mossTuft(): BufferGeometry {
  const made = new Builder();
  const random = seededRandom(27);
  for (let i = 0; i < 4; i++) {
    addCard(made, {
      part: 'hanging', from: 'top', root: new Vector3((random() - 0.5) * 0.7, 0.35 - i * 0.2, 0.03), yaw: (random() - 0.5) * 0.7, pitch: -0.95, droop: 0.55,
      long: lerp(0.4, 0.6, random()), wide: lerp(0.55, 0.85, random()), bends: 2, shade: [1.6, 0.9], flex: 0.012,
    });
  }
  const geometry = made.done(true);
  // Lit as the bark it lies on is.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, (random() - 0.5) * 0.5, 0.35, 0.93);
  geometry.normalizeNormals();
  return geometry;
}

/** Broad-leaved understorey: three crossed stems. */
export function shrub(): BufferGeometry {
  const made = new Builder();
  for (let i = 0; i < 4; i++) {
    addCard(made, {
      part: 'broad', from: 'bottom', root: new Vector3(), yaw: i * 1.6 + 0.3, pitch: 1.36, droop: 0.65, long: 0.95, wide: 0.62, bends: 2, shade: [0.3, 1.1], flex: 0.045,
    });
  }
  return made.done(true);
}

/** Low leaves lying just over the ground. */
export function sorrel(): BufferGeometry {
  const made = new Builder();
  for (let i = 0; i < 3; i++) {
    addCard(made, {
      part: i === 2 ? 'twig' : 'sorrel', from: 'bottom', root: new Vector3(Math.sin(i * 2.1) * 0.05, i === 2 ? 0.012 : 0.05 + i * 0.022, -0.2),
      yaw: 0, pitch: i === 2 ? 0 : 0.05, droop: i === 2 ? 0 : 0.12, long: 0.42, wide: 0.42, bends: 1, shade: [0.85, 1], flex: i === 2 ? 0 : 0.006,
    });
  }
  return made.done(true);
}

/** Boughs of a tall conifer, layer on layer, some hung with moss. At the size of the trunk they belong to. */
export function conifer(boughs: number, bends: number, from: number, top: number, reach: number, trunk: (up: number) => number, moss: number, seed: number): BufferGeometry {
  const made = new Builder();
  const random = seededRandom(seed);
  for (let i = 0; i < boughs; i++) {
    const t = (i + random() * 0.8) / boughs;
    const up = lerp(from, top, t ** 0.85);
    const yaw = i * 2.4 + random() * 0.7;
    const long = reach * lerp(0.7, 1.1, random()) * lerp(1, 0.32, t ** 2);
    const root = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(trunk(up) * 0.6).setY(up);
    addCard(made, {
      part: 'bough', from: 'left', root, yaw, pitch: lerp(0.1, 0.5, t), droop: lerp(0.75, 0.45, random()), long, wide: long * 0.62,
      roll: (random() - 0.5) * 0.7, bends, shade: [0.4, 1], flex: 0.03 * long,
    });
    // The lowest carry curtains of moss, hung from the stem itself.
    if (i < moss) {
      const lift = lerp(0.1, 0.5, t) - 0.1;
      const hook = root.clone().addScaledVector(new Vector3(Math.sin(yaw) * Math.cos(lift), Math.sin(lift), Math.cos(yaw) * Math.cos(lift)), long * 0.22);
      addCard(made, { part: 'hanging', from: 'top', root: hook, yaw: yaw + 1.57, pitch: -1.45, droop: 0.1, long: lerp(0.5, 1.3, random()) * Math.min(reach / 3, 1), wide: long * 0.24, bends: 1, shade: [0.8, 1], flex: 0.05 });
    }
    // Twigs hang below it, so it has body from the side too.
    addCard(made, {
      part: 'bough', from: 'left', root: root.clone().setY(up - long * 0.1), yaw: yaw + 0.12, pitch: lerp(0, 0.4, t), droop: 0.6, long: long * 0.85, wide: long * 0.5,
      roll: 1.15 + random() * 0.5, bends: 1, shade: [0.3, 0.75], flex: 0.03 * long,
    });
  }
  return made.done(true);
}

/** Leafy twigs for the climbing trees. */
export function leafSpray(): BufferGeometry {
  const made = new Builder();
  for (let i = 0; i < 3; i++) {
    addCard(made, { part: 'spray', from: 'left', root: new Vector3(), yaw: i * 2.1, pitch: 0.35, droop: 0.8, long: 0.46, wide: 0.36, roll: (i - 1) * 0.5, bends: 1, shade: [0.55, 1.05], flex: 0.03 });
  }
  return made.done(true);
}

/** Curtains of moss below a branch. */
export function mossCurtain(): BufferGeometry {
  const made = new Builder();
  addCard(made, { part: 'hanging', from: 'top', root: new Vector3(), yaw: 0, pitch: -1.57, droop: 0, long: 1, wide: 1, bends: 2, shade: [0.75, 1], flex: 0.05 });
  return made.done(true);
}

const CHIPS = [
  [0.8, 0.5, 0.33, 0.415], [-0.6, 0.64, 0.48, 0.42], [-0.27, 0.53, -0.8, 0.41], [0.45, -0.3, 0.84, 0.42], [-0.93, -0.2, -0.3, 0.415], [0.55, 0.1, -0.83, 0.42], [0.1, 0.99, 0.05, 0.43],
] as const;

/** The flat-sided block a rock collides with, with its edges worn round. */
export function wornRock(detail: number): BufferGeometry {
  const hull = createRockGeometry();
  const corners = hull.getAttribute('position');
  const faces: { normal: Vector3; off: number }[] = [];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < corners.count; i += 3) {
    a.fromBufferAttribute(corners, i);
    b.fromBufferAttribute(corners, i + 1).sub(a);
    c.fromBufferAttribute(corners, i + 2).sub(a);
    const normal = b.clone().cross(c).normalize();
    faces.push({ normal, off: normal.dot(a) });
  }
  // Joined up, so its sides shade as one surface.
  const ball = new IcosahedronGeometry(1, detail);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  const rock = mergeVertices(ball, 1e-4);
  const at = rock.getAttribute('position');
  const along = new Vector3();
  for (let i = 0; i < at.count; i++) {
    along.fromBufferAttribute(at, i).normalize();
    let out = Infinity;
    for (const face of faces) {
      const facing = face.normal.dot(along);
      if (facing <= 0.01) continue;
      out = Math.min(out, face.off / facing);
    }
    // Chipped flat in a few places and worn in others, never by more than a paw's depth.
    for (const [x, y, z, off] of CHIPS) out = Math.min(out, off / Math.max(along.x * x + along.y * y + along.z * z, 0.01));
    out *= 1 + 0.035 * Math.sin(along.x * 7 + along.y * 4) * Math.sin(along.z * 6 - along.y * 5);
    at.setXYZ(i, along.x * out, along.y * out, along.z * out);
  }
  rock.computeVertexNormals();
  return rock;
}

/** Fallen trunks as one mesh, lying where they collide. */
export function fallenLogs(logs: readonly Log[]): BufferGeometry {
  return mergeGeometries(logs.map(({ position, radius, length, yaw, pitch = 0 }) => {
    const made = new Builder();
    const [at, normal] = [new Vector3(), new Vector3()];
    const [sides, rows] = [18, Math.ceil(length / 0.6)];
    for (let row = 0; row <= rows; row++) {
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        normal.set(0, Math.cos(angle), Math.sin(angle));
        const out = radius * (1 + 0.035 * Math.sin(angle * 5 + row * 0.7) - 0.02);
        made.point(at.copy(normal).multiplyScalar(out).setX(lerp(-0.5, 0.5, row / rows) * length), normal, (i / sides) * Math.max(Math.round(radius * 5), 1), (row / rows) * length / 2.4);
      }
    }
    for (let row = 0; row < rows; row++) made.strip(row * (sides + 1), (row + 1) * (sides + 1), sides);
    for (const end of [-1, 1]) {
      normal.set(end, 0, 0);
      const middle = made.point(at.set((end * length) / 2 - end * radius * 0.25, 0, 0), normal, 0.1, 0.1);
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        made.point(at.set((end * length) / 2, Math.cos(angle) * radius * 0.98, Math.sin(angle) * radius * 0.98), normal, 0.1 + i * 0.01, 0.12);
        if (i) made.triangle(middle, middle + (end > 0 ? i : i + 1), middle + (end > 0 ? i + 1 : i));
      }
    }
    return made.done(false).rotateZ(pitch).rotateY(yaw).translate(...position);
  }));
}

export const giantHeights = {
  near: [-0.8, 0, 0.12, 0.3, 0.55, 0.9, 1.4, 2.1, 3.2, 5, 9, 15, 22, 27, GIANT_HEIGHT],
  far: [-0.8, 0, 0.4, 1, 2.2, 9, 22, GIANT_HEIGHT],
} as const;
