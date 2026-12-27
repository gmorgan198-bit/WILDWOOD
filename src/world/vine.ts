import { MathUtils, Vector3 } from 'three';
import { type Limb, limbPoint } from './limb';

export interface VineData {
  /** Name of the branch it hangs from, and how far along, 0..1. */
  readonly limb: string;
  readonly at: number;
  readonly length: number;
}

const SEGMENTS = 16;
const PASSES = 10;
const GRAVITY = 9.81;
/** Share of its speed a loose vine keeps after a second. */
const KEEPS = 0.22;
const STIFFNESS = 0.06;
const DOWN = new Vector3(0, -1, 0);

/**
 * A hanging vine as a chain of points. While held, the part above the paws is a taut
 * straight line; the creature's own swing is worked out in `Swinger`, not here.
 */
export class Vine {
  readonly anchor = new Vector3();
  readonly length: number;
  readonly points: Vector3[];
  /** Where the points were a step ago, for smooth drawing. */
  readonly before: Vector3[];
  private readonly spacing: number;
  private readonly held = new Vector3();
  private heldAt = 0;
  /** 0 loose, 1 drawn tight to the paws. */
  private taut = 0;
  private holding = false;
  private clock: number;
  private readonly line = new Vector3();

  constructor(readonly data: VineData, limb: Limb, index: number) {
    const from = limb.at(limb.length * data.at, limbPoint());
    this.anchor.copy(from.centre).addScaledVector(DOWN, from.radius * 0.6);
    this.length = data.length;
    this.spacing = data.length / SEGMENTS;
    this.points = Array.from({ length: SEGMENTS + 1 }, (_, i) => this.anchor.clone().addScaledVector(DOWN, i * this.spacing));
    this.before = this.points.map((point) => point.clone());
    this.clock = index * 2.3;
  }

  /** The end of the straight part, by distance from the top. */
  hold(at: Vector3, distance: number): void {
    this.holding = true;
    this.held.copy(at);
    this.heldAt = MathUtils.clamp(distance, 0, this.length);
  }

  letGo(): void {
    this.holding = false;
  }

  step(dt: number): void {
    this.clock += dt;
    this.taut = MathUtils.clamp(this.taut + (this.holding ? dt / 0.14 : -dt / 0.1), 0, 1);
    const keep = KEEPS ** dt;
    const breeze = Math.sin(this.clock * 0.9) * 0.25;
    for (let i = 1; i <= SEGMENTS; i++) {
      const point = this.points[i] as Vector3;
      const old = this.before[i] as Vector3;
      const { x, y, z } = point;
      point.x += (x - old.x) * keep + breeze * dt * dt;
      point.y += (y - old.y) * keep - GRAVITY * dt * dt;
      point.z += (z - old.z) * keep + breeze * 0.6 * dt * dt;
      old.set(x, y, z);
    }
    (this.before[0] as Vector3).copy(this.anchor);
    for (let pass = 0; pass < PASSES; pass++) {
      if (this.taut > 0) this.drawTight();
      for (let i = 0; i < SEGMENTS; i++) this.join(i);
      for (let i = 1; i < SEGMENTS; i++) this.stiffen(i);
    }
    if (this.taut > 0) this.drawTight();
  }

  private pinned(i: number): boolean {
    return i === 0 || (this.taut >= 1 && i * this.spacing <= this.heldAt);
  }

  /** A vine resists sharp bends, unlike string. */
  private stiffen(i: number): void {
    if (this.pinned(i)) return;
    this.line.addVectors(this.points[i - 1] as Vector3, this.points[i + 1] as Vector3).multiplyScalar(0.5);
    (this.points[i] as Vector3).lerp(this.line, STIFFNESS);
  }

  private join(i: number): void {
    const a = this.points[i] as Vector3;
    const b = this.points[i + 1] as Vector3;
    this.line.subVectors(b, a);
    const long = this.line.length();
    this.line.multiplyScalar((long - this.spacing) / Math.max(long, 1e-6));
    if (this.pinned(i) && this.pinned(i + 1)) return;
    if (this.pinned(i)) b.sub(this.line);
    else if (this.pinned(i + 1)) a.add(this.line);
    else {
      a.addScaledVector(this.line, 0.5);
      b.addScaledVector(this.line, -0.5);
    }
  }

  private drawTight(): void {
    const share = MathUtils.smoothstep(this.taut, 0, 1);
    for (let i = 1; i <= SEGMENTS && i * this.spacing <= this.heldAt; i++) {
      this.line.lerpVectors(this.anchor, this.held, (i * this.spacing) / this.heldAt);
      (this.points[i] as Vector3).lerp(this.line, share);
    }
    // The first loose point starts from the paws, wherever they are between two others.
    const next = Math.floor(this.heldAt / this.spacing) + 1;
    if (next > SEGMENTS) return;
    const point = this.points[next] as Vector3;
    this.line.subVectors(point, this.held);
    const gap = next * this.spacing - this.heldAt;
    this.line.setLength(gap).add(this.held);
    point.lerp(this.line, share);
  }

  /** Distance from the top of the place nearest to a point, which is written to `out`. */
  nearest(point: Vector3, out: Vector3): number {
    let best = Infinity;
    let distance = 0;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = this.points[i] as Vector3;
      this.line.subVectors(this.points[i + 1] as Vector3, a);
      const t = MathUtils.clamp(
        ((point.x - a.x) * this.line.x + (point.y - a.y) * this.line.y + (point.z - a.z) * this.line.z) / Math.max(this.line.lengthSq(), 1e-9), 0, 1);
      const gap = Math.hypot(a.x + this.line.x * t - point.x, a.y + this.line.y * t - point.y, a.z + this.line.z * t - point.z);
      if (gap >= best) continue;
      best = gap;
      distance = (i + t) * this.spacing;
      out.copy(a).addScaledVector(this.line, t);
    }
    return distance;
  }

  /** The drawn vine this far from the top, between two steps. */
  drawnAt(distance: number, alpha: number, out: Vector3): Vector3 {
    const along = MathUtils.clamp(distance / this.spacing, 0, SEGMENTS);
    const i = Math.min(Math.floor(along), SEGMENTS - 1);
    const t = along - i;
    // A smooth curve through the points, so a bend is never a corner.
    out.set(0, 0, 0);
    this.addPoint(out, i - 1, alpha, (((2 - t) * t - 1) * t) / 2);
    this.addPoint(out, i, alpha, ((3 * t - 5) * t * t + 2) / 2);
    this.addPoint(out, i + 1, alpha, (((4 - 3 * t) * t + 1) * t) / 2);
    this.addPoint(out, i + 2, alpha, ((t - 1) * t * t) / 2);
    return out;
  }

  private addPoint(out: Vector3, i: number, alpha: number, share: number): void {
    const j = MathUtils.clamp(i, 0, SEGMENTS);
    out.addScaledVector(this.line.lerpVectors(this.before[j] as Vector3, this.points[j] as Vector3, alpha), share);
  }
}

export function createVines(data: readonly VineData[], limbs: readonly Limb[]): Vine[] {
  return data.map((vine, i) => {
    const limb = limbs.find((candidate) => candidate.data.name === vine.limb);
    if (!limb) throw new Error(`No branch called "${vine.limb}" for a vine`);
    return new Vine(vine, limb, i);
  });
}
