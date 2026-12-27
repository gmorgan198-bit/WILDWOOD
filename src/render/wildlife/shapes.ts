import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';

/** Which part of the body a point belongs to, for bending it. The number is read in herd.ts. */
export const PART = { body: 0, wing: 1, hindWing: 2, head: 3, leg: 4, foreLeg: 5, hindLeg: 6, tail: 7 } as const;
/** Which of the animal's three colours it wears, and three it has no say in: dark horn, clear wing, and flight feathers, darker than its back. */
export const COAT = { back: 0, under: 1, head: 2, dark: 3, clear: 4, flight: 5 } as const;
type Coated = number | ((x: number, y: number, z: number) => number);

/** One cross-section: place along the body, height, half width, half height. */
type Ring = readonly [number, number, number, number];

/** Builds small animals out of tubes and fins. Forward is +z, up is +y, and the feet stand on y = 0. */
class Builder {
  private readonly positions: number[] = [];
  private readonly joints: number[] = [];
  private readonly index: number[] = [];

  /** @param pivot height and place along the body that this part turns about. */
  private point(x: number, y: number, z: number, part: number, coat: Coated, pivot: readonly [number, number]): number {
    this.positions.push(x, y, z);
    this.joints.push(part, typeof coat === 'number' ? coat : coat(x, y, z), ...pivot);
    return this.positions.length / 3 - 1;
  }

  tube(rings: readonly Ring[], sides: number, part: number, coat: Coated, { x = 0, pivot = [0, 0] as readonly [number, number], tufts = 0 } = {}): this {
    const first = this.positions.length / 3;
    for (const [z, y, wide, high] of rings) {
      for (let i = 0; i < sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const out = i % 2 ? 1 - tufts : 1 + tufts;
        this.point(x + Math.sin(angle) * wide * out, y + Math.cos(angle) * high * out, z, part, coat, pivot);
      }
    }
    for (let row = 0; row < rings.length - 1; row++) {
      for (let i = 0; i < sides; i++) {
        const [a, b] = [first + row * sides + i, first + row * sides + ((i + 1) % sides)];
        this.index.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
    return this;
  }

  /** A leg or an ear: a thin tapering post from one point to another. */
  post(from: readonly [number, number, number], to: readonly [number, number, number], thick: number, thin: number, part: number, coat: Coated, pivot: readonly [number, number] = [0, 0]): this {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const axis = b.clone().sub(a).normalize();
    const side = new Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const other = new Vector3().crossVectors(axis, side);
    const first = this.positions.length / 3;
    for (const [middle, size] of [[a, thick], [b, thin]] as const) {
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2;
        const p = middle.clone().addScaledVector(side, Math.cos(angle) * size).addScaledVector(other, Math.sin(angle) * size);
        this.point(p.x, p.y, p.z, part, coat, pivot);
      }
    }
    for (let i = 0; i < 4; i++) {
      const [c, d] = [first + i, first + ((i + 1) % 4)];
      this.index.push(c, d, c + 4, d, d + 4, c + 4);
    }
    return this;
  }

  /** A flat fin on both sides of the body, from its outline: distance out, height, place along. */
  wings(outline: readonly (readonly [number, number, number])[], part: number, coat: Coated, pivot: readonly [number, number]): this {
    for (const side of [1, -1]) {
      const corners = outline.map(([x, y, z]) => this.point(x * side, y, z, part, coat, pivot));
      for (let i = 1; i < corners.length - 1; i++) {
        const [a, b, c] = [corners[0], corners[i], corners[i + 1]] as [number, number, number];
        this.index.push(...(side > 0 ? [a, b, c] : [a, c, b]));
      }
    }
    return this;
  }

  /** One flat fin across the middle, such as a bird's tail. */
  fan(outline: readonly (readonly [number, number, number])[], part: number, coat: Coated, pivot: readonly [number, number] = [0, 0]): this {
    const corners = outline.map(([x, y, z]) => this.point(x, y, z, part, coat, pivot));
    for (let i = 1; i < corners.length - 1; i++) this.index.push(corners[0] as number, corners[i] as number, corners[i + 1] as number);
    return this;
  }

  done(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('joint', new Float32BufferAttribute(this.joints, 4));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

const both = (x: number): readonly number[] => [x, -x];

/** A small round songbird, 13 cm from beak to tail. */
export function songbird(): BufferGeometry {
  const made = new Builder();
  const coat = (_x: number, y: number, z: number): number => (y < 0.044 + Math.max(z, 0) * 0.55 ? COAT.under : COAT.back);
  made.tube([[-0.046, 0.046, 0.001, 0.001], [-0.036, 0.045, 0.014, 0.012], [-0.016, 0.042, 0.025, 0.023], [0.006, 0.043, 0.029, 0.028], [0.024, 0.051, 0.025, 0.026], [0.036, 0.062, 0.018, 0.019], [0.044, 0.068, 0.008, 0.01]], 9, PART.body, coat);
  // Head, with a pale bib and a dark eye.
  const face = (_x: number, y: number, z: number): number => (z > 0.031 && y < 0.079 ? COAT.under : COAT.head);
  made.tube([[0.018, 0.074, 0.003, 0.003], [0.024, 0.076, 0.014, 0.014], [0.036, 0.078, 0.0185, 0.018], [0.047, 0.077, 0.0145, 0.014], [0.054, 0.0755, 0.006, 0.006]], 8, PART.head, face, { pivot: [0.066, 0.03] });
  made.tube([[0.052, 0.0755, 0.0045, 0.0045], [0.066, 0.0735, 0.0004, 0.0004]], 5, PART.head, COAT.dark, { pivot: [0.066, 0.03] });
  for (const x of both(0.0162)) made.tube([[0.0375, 0.081, 0.0004, 0.0004], [0.041, 0.081, 0.0034, 0.0036], [0.0445, 0.081, 0.0004, 0.0004]], 5, PART.head, COAT.dark, { x, pivot: [0.066, 0.03] });
  made.fan([[0, 0.048, -0.036], [0.01, 0.047, -0.05], [0.014, 0.046, -0.094], [0, 0.047, -0.089], [-0.014, 0.046, -0.094], [-0.01, 0.047, -0.05]], PART.body, COAT.flight);
  made.wings([[0.018, 0.058, 0.022], [0.05, 0.059, 0.028], [0.085, 0.058, 0.014], [0.108, 0.057, -0.018], [0.09, 0.057, -0.026], [0.06, 0.057, -0.032], [0.034, 0.057, -0.034], [0.018, 0.057, -0.028]], PART.wing, (x, _y, z) => (Math.abs(x) > 0.055 || z < -0.02 ? COAT.flight : COAT.back), [0.058, 0.02]);
  for (const x of both(0.011)) {
    made.post([x, 0.024, 0.002], [x * 1.1, 0.001, 0.008], 0.0022, 0.0014, PART.leg, COAT.dark, [0.026, 0.002]);
    made.post([x * 1.1, 0.002, 0.0], [x * 1.1, 0.002, 0.019], 0.0016, 0.001, PART.leg, COAT.dark, [0.026, 0.002]);
  }
  return made.done();
}

/** A squirrel on all fours, 21 cm of body and as much tail. */
export function squirrel(): BufferGeometry {
  const made = new Builder();
  const coat = (_x: number, y: number, z: number): number => (y < 0.036 + Math.max(z, 0) * 0.16 ? COAT.under : COAT.back);
  made.tube([[-0.082, 0.056, 0.002, 0.002], [-0.074, 0.054, 0.02, 0.022], [-0.05, 0.053, 0.037, 0.038], [-0.02, 0.055, 0.037, 0.038], [0.015, 0.055, 0.031, 0.032], [0.045, 0.058, 0.028, 0.03], [0.066, 0.068, 0.02, 0.022], [0.078, 0.077, 0.012, 0.014]], 10, PART.body, coat);
  const face = (_x: number, y: number, z: number): number => (y < 0.076 && z > 0.07 ? COAT.under : COAT.head);
  const neck: readonly [number, number] = [0.074, 0.066];
  made.tube([[0.062, 0.084, 0.004, 0.004], [0.068, 0.085, 0.017, 0.018], [0.084, 0.087, 0.021, 0.0205], [0.102, 0.083, 0.0155, 0.0155], [0.116, 0.078, 0.0085, 0.009], [0.123, 0.076, 0.002, 0.002]], 9, PART.head, face, { pivot: neck });
  for (const x of both(0.0165)) made.tube([[0.09, 0.0905, 0.0006, 0.0006], [0.095, 0.0905, 0.0044, 0.005], [0.1, 0.0905, 0.0006, 0.0006]], 6, PART.head, COAT.dark, { x, pivot: neck });
  made.tube([[0.12, 0.0785, 0.0035, 0.003], [0.1255, 0.0775, 0.0005, 0.0005]], 5, PART.head, COAT.dark, { pivot: neck });
  for (const x of both(0.013)) made.post([x, 0.1, 0.078], [x * 1.25, 0.127, 0.073], 0.0075, 0.0012, PART.head, COAT.head, neck);
  for (const x of both(0.019)) {
    made.post([x, 0.052, 0.052], [x, 0.022, 0.058], 0.0105, 0.006, PART.foreLeg, COAT.back, [0.052, 0.052]);
    made.post([x, 0.024, 0.058], [x, 0.003, 0.055], 0.006, 0.0042, PART.foreLeg, COAT.back, [0.052, 0.052]);
    made.post([x, 0.004, 0.05], [x, 0.004, 0.071], 0.0046, 0.0028, PART.foreLeg, COAT.head, [0.052, 0.052]);
  }
  for (const x of both(0.027)) {
    made.post([x, 0.05, -0.05], [x * 1.08, 0.024, -0.03], 0.021, 0.0095, PART.hindLeg, COAT.back, [0.05, -0.05]);
    made.post([x * 1.08, 0.027, -0.028], [x, 0.004, -0.056], 0.008, 0.0045, PART.hindLeg, COAT.back, [0.05, -0.05]);
    made.post([x, 0.004, -0.06], [x, 0.004, -0.018], 0.0056, 0.0034, PART.hindLeg, COAT.head, [0.05, -0.05]);
  }
  // The tail is straight here and curls when drawn. It is flattened and full, narrow at the root.
  const tail: Ring[] = [[0, 0.056, 0.011, 0.012], [-0.02, 0.056, 0.019, 0.017], [-0.05, 0.056, 0.031, 0.022], [-0.08, 0.056, 0.037, 0.024], [-0.11, 0.056, 0.039, 0.024], [-0.145, 0.056, 0.035, 0.022], [-0.18, 0.056, 0.023, 0.015], [-0.2, 0.056, 0.002, 0.002]].map(([z, y, w, h]): Ring => [(z as number) - 0.074, y as number, w as number, h as number]);
  made.tube([...tail].reverse(), 12, PART.tail, COAT.back, { pivot: [0.056, -0.074], tufts: 0.13 });
  return made.done();
}

/** Wings 5 cm across. */
export function butterfly(): BufferGeometry {
  const made = new Builder();
  made.tube([[-0.013, 0.006, 0.0004, 0.0004], [-0.006, 0.006, 0.0016, 0.0016], [0.004, 0.006, 0.002, 0.002], [0.01, 0.0065, 0.0014, 0.0014], [0.012, 0.0065, 0.0003, 0.0003]], 5, PART.body, COAT.head);
  // A dark edge with the coloured part laid just over and under it.
  const fore = [[0.001, 0, 0.004], [0.01, 0, 0.014], [0.021, 0, 0.0185], [0.0265, 0, 0.0165], [0.0245, 0, 0.007], [0.019, 0, -0.0005], [0.001, 0, -0.002]] as const;
  const hind = [[0.001, 0, 0.001], [0.016, 0, 0], [0.0205, 0, -0.006], [0.0185, 0, -0.0145], [0.0115, 0, -0.0185], [0.005, 0, -0.0145], [0.001, 0, -0.006]] as const;
  const inner = (outline: typeof fore | typeof hind, y: number): [number, number, number][] => outline.map(([x, , z]) => [x * 0.84, 0.0065 + y, z * 0.84]);
  for (const outline of [fore, hind]) {
    made.wings(outline.map(([x, , z]) => [x, 0.0065, z]), PART.wing, COAT.under, [0.0065, 0]);
    for (const y of [0.0005, -0.0005]) made.wings(inner(outline, y), PART.wing, COAT.back, [0.0065, 0]);
  }
  return made.done();
}

/** 7 cm long, with two pairs of clear wings. */
export function dragonfly(): BufferGeometry {
  const made = new Builder();
  made.tube([[-0.05, 0, 0.0006, 0.0006], [-0.047, 0, 0.0017, 0.0016], [-0.02, 0, 0.0013, 0.0013], [-0.002, 0.0005, 0.0017, 0.0018]], 6, PART.body, (_x, _y, z) => (Math.sin(z * 900) > 0.55 ? COAT.under : COAT.back));
  made.tube([[-0.004, 0.001, 0.0016, 0.0018], [0.004, 0.0015, 0.0036, 0.0042], [0.011, 0.001, 0.0028, 0.003], [0.013, 0.0005, 0.001, 0.001]], 7, PART.body, COAT.back);
  made.tube([[0.0125, 0.001, 0.0012, 0.0012], [0.0155, 0.001, 0.0042, 0.0032], [0.0185, 0.0005, 0.0018, 0.0016]], 7, PART.body, COAT.head);
  made.wings([[0.002, 0.0045, 0.009], [0.02, 0.0045, 0.0125], [0.041, 0.0045, 0.0115], [0.044, 0.0045, 0.0085], [0.036, 0.0045, 0.0045], [0.014, 0.0045, 0.0045]], PART.wing, COAT.clear, [0.0045, 0]);
  made.wings([[0.002, 0.004, 0.003], [0.02, 0.004, 0.0035], [0.039, 0.004, 0.001], [0.0405, 0.004, -0.002], [0.03, 0.004, -0.0075], [0.012, 0.004, -0.0075]], PART.hindWing, COAT.clear, [0.004, 0]);
  return made.done();
}

/** A long-winged bird a metre and a quarter across, only ever seen from far below. */
export function soarer(): BufferGeometry {
  const made = new Builder();
  made.tube([[-0.2, 0, 0.01, 0.01], [-0.08, 0, 0.06, 0.055], [0.08, 0, 0.065, 0.06], [0.2, 0.01, 0.035, 0.035], [0.27, 0, 0.004, 0.004]], 6, PART.body, COAT.back);
  made.fan([[0, 0, -0.15], [0.1, 0, -0.33], [0, 0, -0.35], [-0.1, 0, -0.33]], PART.body, COAT.back);
  made.wings([[0.03, 0.02, 0.12], [0.3, 0.03, 0.15], [0.55, 0.05, 0.08], [0.66, 0.07, -0.05], [0.56, 0.05, -0.08], [0.3, 0.02, -0.1], [0.03, 0.01, -0.1]], PART.wing, COAT.back, [0.02, 0]);
  return made.done();
}
