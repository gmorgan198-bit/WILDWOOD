import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';

/** A trunk or branch as plain data: a smooth line of points with a thickness at each. */
export interface LimbData {
  readonly name: string;
  readonly kind: 'trunk' | 'branch';
  readonly climbable: boolean;
  /** x, y, z, radius. */
  readonly points: readonly (readonly [number, number, number, number])[];
  /** How far along a climber may go, 0..1. */
  readonly climbTo: number;
}

const SPACING = 0.35;

/** One moment on a limb: middle, direction and thickness. */
export interface LimbPoint {
  readonly centre: Vector3;
  readonly axis: Vector3;
  radius: number;
}

export const limbPoint = (): LimbPoint => ({ centre: new Vector3(), axis: new Vector3(), radius: 0 });

/**
 * The exact round surface of a limb. Drawing, collision and climbing all use the
 * same samples, so paws meet the bark that is seen.
 */
export class Limb {
  readonly samples: readonly LimbPoint[];
  readonly length: number;
  /** Furthest distance along that may be climbed. */
  readonly climbEnd: number;
  private readonly spacing: number;
  private readonly offset = new Vector3();
  private readonly found = limbPoint();

  constructor(readonly data: LimbData) {
    const curve = new CatmullRomCurve3(data.points.map(([x, y, z]) => new Vector3(x, y, z)), false, 'centripetal');
    curve.arcLengthDivisions = 400;
    this.length = curve.getLength();
    const count = Math.max(2, Math.ceil(this.length / SPACING));
    this.spacing = this.length / count;
    this.climbEnd = this.length * data.climbTo;
    this.samples = Array.from({ length: count + 1 }, (_, i) => {
      const at = Math.min(curve.getUtoTmapping(i / count, Math.min(i * this.spacing, this.length)), 1);
      const along = at * (data.points.length - 1);
      const k = Math.min(Math.floor(along), data.points.length - 2);
      const radius = MathUtils.lerp(data.points[k]?.[3] ?? 0, data.points[k + 1]?.[3] ?? 0, along - k);
      return { centre: curve.getPoint(at), axis: curve.getTangent(at), radius };
    });
  }

  /** Whether the bark is the same distance out in every direction. */
  get round(): boolean {
    return true;
  }

  /** Whether it is rock, which has a surface but no middle line. */
  get rough(): boolean {
    return false;
  }

  /** How far out the bark is, in one direction from a place on the limb. */
  bark(here: LimbPoint, _outward: Vector3): number {
    return here.radius;
  }

  at(distance: number, out: LimbPoint): LimbPoint {
    const along = MathUtils.clamp(distance / this.spacing, 0, this.samples.length - 1);
    const i = Math.min(Math.floor(along), this.samples.length - 2);
    const a = this.samples[i] as LimbPoint;
    const b = this.samples[i + 1] as LimbPoint;
    out.centre.lerpVectors(a.centre, b.centre, along - i);
    out.axis.lerpVectors(a.axis, b.axis, along - i).normalize();
    out.radius = MathUtils.lerp(a.radius, b.radius, along - i);
    return out;
  }

  /** Distance along the limb of the place nearest to a point. */
  nearest(point: Vector3): number {
    let best = Infinity;
    let distance = 0;
    for (let i = 0; i < this.samples.length - 1; i++) {
      const a = (this.samples[i] as LimbPoint).centre;
      const ab = this.offset.subVectors((this.samples[i + 1] as LimbPoint).centre, a);
      const t = MathUtils.clamp(
        ((point.x - a.x) * ab.x + (point.y - a.y) * ab.y + (point.z - a.z) * ab.z) / ab.lengthSq(), 0, 1);
      const gap = Math.hypot(a.x + ab.x * t - point.x, a.y + ab.y * t - point.y, a.z + ab.z * t - point.z);
      if (gap < best) {
        best = gap;
        distance = (i + t) * this.spacing;
      }
    }
    return distance;
  }

  /** Gap from a point to the bark, counting the ends too. Negative inside. */
  gap(point: Vector3): number {
    const here = this.at(this.nearest(point), this.found);
    return point.distanceTo(here.centre) - this.bark(here, this.offset.subVectors(point, here.centre));
  }

  /**
   * The bark closest to a point, for taking hold of. Writes the direction out from the
   * middle of the limb to that bark. Returns the gap to it.
   */
  closest(point: Vector3, onBark: Vector3, outward: Vector3): number {
    return this.surface(point, onBark, outward);
  }

  /** Writes the bark nearest to a point and its outward direction. Returns the gap to it. */
  surface(point: Vector3, onBark: Vector3, normal: Vector3): number {
    const here = this.at(this.nearest(point), this.found);
    const { centre, axis } = here;
    normal.subVectors(point, centre);
    normal.addScaledVector(axis, -normal.dot(axis));
    const out = normal.length();
    normal.divideScalar(Math.max(out, 1e-6));
    const radius = this.bark(here, normal);
    onBark.copy(centre).addScaledVector(normal, radius);
    return out - radius;
  }
}
