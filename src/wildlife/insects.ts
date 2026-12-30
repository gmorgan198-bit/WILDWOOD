import { MathUtils, Quaternion, Vector3 } from 'three';
import { LOWER, RIVER } from '../data/river';
import { lakeAt } from '../world/lake';
import { type Coat, wildlifeConfig } from '../data/wildlife';
import { type Animal, between, type Dweller, ease, face, pick, type Watcher } from './animal';
import type { Places } from './places';

const { lerp } = MathUtils;
const [way, flutter] = [new Vector3(), new Vector3()];
const wanted = new Quaternion();

/** Wanders about one clearing on an unsteady line, and settles now and then. Pose: wing angle. */
export class Butterfly implements Dweller {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly pose: [number, number, number, number] = [0, 0, 0, 0];
  readonly size: number;
  readonly coat: Coat;
  awake = false;
  grown = 0;
  private readonly velocity = new Vector3();
  private readonly to = new Vector3();
  private readonly home = new Vector3();
  private settling = false;
  private rest = 0;
  private clock: number;
  private leave = 0;
  /** Seconds until it next looks where it is going. */
  private watch = 0;

  constructor(private readonly random: () => number, private readonly places: Places) {
    this.size = wildlifeConfig.butterflies.size * (0.8 + random() * 0.4);
    this.coat = pick(random, wildlifeConfig.butterflies.coats);
    this.clock = random() * 60;
  }

  settle(x: number, z: number): boolean {
    const { home, at, to, places } = this;
    if (!places.floor(x, z, way) || !places.clear(at.copy(way).setY(way.y + 0.4), to.copy(way).setY(way.y + 1.7), 0.25)) return false;
    home.copy(way);
    at.copy(home).setY(home.y + 0.8);
    to.copy(at);
    this.velocity.set(0, 0, 0);
    this.settling = false;
    this.rest = 0;
    return true;
  }

  update(watcher: Watcher, seconds: number): void {
    const { at, velocity, to, pose, random } = this;
    const { speed } = wildlifeConfig.butterflies;
    this.clock += seconds;
    this.leave -= seconds;
    const disturbed = at.distanceTo(watcher.position) < 1.1;
    if (this.rest > 0) {
      this.rest = disturbed ? 0 : this.rest - seconds;
      // Slowly opens and closes its wings.
      pose[0] += (0.75 + 0.6 * Math.sin(this.clock * 1.6) - pose[0]) * ease(8, seconds);
      if (this.rest <= 0) this.choose(watcher);
      return;
    }
    let blocked = false;
    way.subVectors(to, at);
    const left = way.length();
    if (this.settling && left < 0.03) {
      at.copy(to);
      velocity.set(0, 0, 0);
      this.rest = 2 + random() * 6;
      return;
    }
    if ((!this.settling && left < 0.35) || this.leave < 0 || (disturbed && this.settling)) this.choose(watcher);
    // Comes down onto its place from above.
    if (this.settling) way.y += Math.min(0.5, Math.hypot(way.x, way.z) * 0.7);
    const calm = this.settling ? Math.min(1, left / 0.6) : 1;
    way.multiplyScalar((speed * Math.max(calm, 0.25)) / Math.max(left, 0.01));
    // Each wingbeat throws it a little way off its line.
    const t = this.clock;
    flutter.set(Math.sin(t * 5.1) + Math.sin(t * 8.7), 1.5 * Math.sin(t * 6.3) + Math.sin(t * 11.9), Math.cos(t * 5.9) + Math.sin(t * 7.3)).multiplyScalar(0.55 * calm);
    velocity.lerp(way.add(flutter), ease(6, seconds));
    // Turns back from anything it is blown towards.
    this.watch -= seconds;
    if (this.watch < 0) {
      this.watch = 0.2;
      blocked = !(this.settling && left < 0.5) && !this.places.clear(at, flutter.copy(at).addScaledVector(velocity, 0.4), 0.08);
    }
    if (blocked) {
      velocity.multiplyScalar(-0.6);
      this.choose(watcher);
    }
    at.addScaledVector(velocity, seconds);
    if (this.settling && at.y < to.y) at.y = Math.min(to.y, at.y + 2 * seconds);
    flutter.set(velocity.x, 0.35, velocity.z);
    if (Math.hypot(velocity.x, velocity.z) > 0.05) this.turn.slerp(face(wanted, flutter), ease(6, seconds));
    pose[0] = 0.35 + 1.05 * Math.sin(t * 52);
  }

  private choose(watcher: Watcher): void {
    const { random, home, to, at } = this;
    const { wander } = wildlifeConfig.butterflies;
    this.leave = 6;
    for (let tries = 0; tries < 4; tries++) {
      const angle = random() * Math.PI * 2;
      const far = Math.sqrt(random()) * wander;
      const floor = this.places.floor(home.x + Math.sin(angle) * far, home.z + Math.cos(angle) * far, to);
      if (!floor || !this.places.outside(to, 0.15) || to.distanceTo(watcher.position) < 1.5) continue;
      this.settling = random() < 0.22;
      to.y += this.settling ? 0.02 : 0.3 + random() * 1.4;
      if (this.places.clear(at, flutter.copy(to).setY(to.y + (this.settling ? 0.25 : 0)), 0.2)) return;
    }
    // Nowhere clear: hangs about where it is.
    this.settling = false;
    to.copy(at).setY((this.places.floor(at.x, at.z, to)?.y ?? home.y) + 1);
    this.leave = 0.8;
  }
}

/** Hangs over the water, then darts to hang somewhere else. Pose: wing angle. */
export class Dragonfly implements Dweller {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly pose: [number, number, number, number] = [0, 0, 0, 0];
  readonly size: number;
  readonly coat: Coat;
  awake = false;
  grown = 0;
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly hang = new Vector3();
  /** The stretch of water it keeps to. */
  private reach = { x: 0, z: 0, half: 1, level: LOWER };
  private along = 1;
  private seconds = 1;
  private hover: number;
  private clock: number;

  constructor(private readonly random: () => number, private readonly places: Places) {
    this.size = wildlifeConfig.dragonflies.size * (0.85 + random() * 0.3);
    this.coat = pick(random, wildlifeConfig.dragonflies.coats);
    this.hover = random() * 2;
    this.clock = random() * 60;
  }

  settle(x: number, z: number): boolean {
    const reach = RIVER.find((part) => Math.hypot(part.x - x, part.z - z) < part.half);
    // Along the shore of a lake, not out in the middle.
    const lake = reach ? null : lakeAt(x, z, 0);
    if (reach) this.reach = { ...reach, level: LOWER };
    else if (lake && lake.beyond > -7 && lake.beyond < -1.5) this.reach = { x, z, half: Math.min(-lake.beyond, 4), level: lake.lake.level };
    else return false;
    this.spot(this.hang);
    // Not inside a rock: nothing in the way down to it from above.
    if (!this.places.clear(way.copy(this.hang).setY(this.hang.y + 2), this.hang, 0.12)) return false;
    this.at.copy(this.hang);
    this.along = 1;
    return true;
  }

  update(watcher: Watcher, seconds: number): void {
    const { at, hang, from, to } = this;
    this.clock += seconds;
    if (this.along < 1) {
      this.along = Math.min(1, this.along + seconds / this.seconds);
      hang.lerpVectors(from, to, MathUtils.smootherstep(this.along, 0, 1));
      way.subVectors(to, from).setY(0);
      // Nose down to speed up, up to brake.
      way.normalize().setY((this.along - 0.45) * 0.5);
      this.turn.slerp(face(wanted, way), ease(12, seconds));
    } else {
      this.hover -= seconds * (at.distanceTo(watcher.position) < 1.8 ? 8 : 1);
      if (this.hover < 0) this.dart();
    }
    const t = this.clock;
    at.set(hang.x + Math.sin(t * 2.3) * 0.02, hang.y + Math.sin(t * 3.7) * 0.025, hang.z + Math.cos(t * 2.9) * 0.02);
    // The two pairs of wings beat out of step.
    this.pose[0] = Math.sin(t * 190) * 0.5;
    this.pose[1] = Math.sin(t * 190 + 2) * 0.5;
  }

  private dart(): void {
    const { from, to, hang, random } = this;
    const { speed, hover } = wildlifeConfig.dragonflies;
    this.hover = between(random, hover);
    this.spot(to);
    from.copy(hang);
    if (!this.places.clear(from, to, 0.08)) return;
    this.seconds = Math.max(0.3, (from.distanceTo(to) / speed) * 1.6);
    this.along = 0;
  }

  private spot(to: Vector3): void {
    const { x, z, half, level } = this.reach;
    const [far, angle] = [Math.sqrt(this.random()) * half * 0.95, this.random() * Math.PI * 2];
    to.set(x + Math.sin(angle) * far, level + between(this.random, wildlifeConfig.dragonflies.height), z + Math.cos(angle) * far);
  }
}

/** Large birds circling over the tops of the trees, seen through the gaps. Pose: wing angle. */
export class Soarer implements Animal {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly pose: [number, number, number, number] = [0, 0, 0, 1];
  readonly size: number;
  readonly coat = wildlifeConfig.soaring.coat;
  awake = true;
  grown = 1;
  private clock: number;

  constructor(private readonly middle: Vector3, private readonly radius: number, private readonly lag: number, private readonly seed: number) {
    this.size = wildlifeConfig.soaring.size * (0.9 + 0.2 * Math.abs(Math.sin(seed)));
    this.clock = seed * 10;
  }

  /** There are always some overhead. Those left far behind are out of sight when they move on. */
  keepOver({ x, z }: Vector3): void {
    const { middle } = this;
    if (Math.abs(x - middle.x) > 100) middle.x += Math.round((x - middle.x) / 160) * 160;
    if (Math.abs(z - middle.z) > 100) middle.z += Math.round((z - middle.z) / 160) * 160;
  }

  update(_watcher: Watcher, seconds: number): void {
    this.clock += seconds;
    const t = this.clock;
    const turn = (t * wildlifeConfig.soaring.speed) / this.radius - this.lag;
    const wide = this.radius + Math.sin(t * 0.21 + this.seed) * 2.5;
    const { at, middle } = this;
    at.set(middle.x + Math.sin(turn) * wide, middle.y + Math.sin(t * 0.17 + this.seed * 2) * 1.4, middle.z + Math.cos(turn) * wide);
    way.set(Math.cos(turn), 0, -Math.sin(turn));
    // Banks into the turn.
    flutter.set(-Math.sin(turn) * 0.38, 1, -Math.cos(turn) * 0.38);
    face(this.turn, way, flutter);
    // A few slow beats, then a long glide.
    const beating = MathUtils.smoothstep(Math.sin(t * 0.55 + this.seed * 3), 0.25, 0.55);
    this.pose[0] = 0.12 + Math.sin(t * 12) * 0.5 * beating;
  }
}

export function createSoarers(random: () => number): Soarer[] {
  const { flocks, each, radius, height } = wildlifeConfig.soaring;
  return Array.from({ length: flocks }, (_, i) => {
    const angle = (i / flocks) * Math.PI * 2 + 0.6;
    const middle = new Vector3(Math.sin(angle) * 22, between(random, height), Math.cos(angle) * 22);
    const wide = between(random, radius);
    return Array.from({ length: each }, (__, k) => new Soarer(middle, wide + lerp(-2, 2, random()), k * 0.16 + random() * 0.08, i * 7 + k * 1.7));
  }).flat();
}
