import { MathUtils, Quaternion, Vector3 } from 'three';
import { type Coat, wildlifeConfig } from '../data/wildlife';
import { limbPoint } from '../world/limb';
import type { Stem, Stems } from '../world/stem';
import { between, type Dweller, ease, face, pick, type Watcher } from './animal';
import type { Places } from './places';

const config = wildlifeConfig.squirrels;
const { clamp, lerp } = MathUtils;
/** Where it gets on and off the trunk, above the floor. */
const FOOT = 0.16;

const [out, normal, forward, goal, probe] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const wanted = new Quaternion();
const here = limbPoint();

/** Somewhere to sit, and its direction from the tree. */
interface Spot { readonly spot: Vector3; readonly angle: number }

type Doing = 'sit' | 'run' | 'climb' | 'cling' | 'descend';

/**
 * A squirrel with one tree of its own. It forages round the foot, and when the creature comes
 * near it runs for the trunk and up the far side, coming down once things are quiet.
 * Pose: gait (radians), how fully it gallops, sitting up, tail curl.
 */
export class Squirrel implements Dweller {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly pose: [number, number, number, number] = [0, 0, 0, 0.6];
  readonly size = config.size;
  readonly coat: Coat;
  awake = false;
  grown = 0;
  doing: Doing = 'sit';
  private wait: number;
  private to = new Vector3();
  private spots: readonly Spot[] = [];
  /** The one it lives in. Set by `settle`, before anything else. */
  tree: Stem;
  private attached = false;
  private fleeing = false;
  /** Its place on the trunk: distance along it and angle round it. */
  private along = 0;
  private angle = 0;
  private refuge = 0;
  private speed = 0;

  constructor(private readonly random: () => number, private readonly places: Places, private readonly stems: Stems, private readonly taken: (tree: Stem) => boolean) {
    this.tree = stems.trees[0] as Stem;
    this.coat = pick(random, config.coats);
    this.wait = 1 + random() * 4;
  }

  settle(x: number, z: number): boolean {
    const { random } = this;
    const near = [...this.stems.trees, ...this.stems.giants].filter(({ foot, data }) => data.climbable && Math.hypot(foot.x - x, foot.z - z) < 6);
    const tree = near.length ? pick(random, near) : null;
    if (!tree || this.taken(tree)) return false;
    const spots = findSpots(random, this.places, tree);
    if (spots.length < 4) return false;
    const { spot, angle } = pick(random, spots);
    this.tree = tree;
    this.spots = spots;
    this.at.copy(spot);
    this.to = spot;
    this.angle = angle;
    this.doing = 'sit';
    this.fleeing = this.attached = false;
    face(this.turn, forward.set(Math.sin(angle), 0, Math.cos(angle)));
    return true;
  }

  get onTrunk(): boolean {
    return this.doing === 'climb' || this.doing === 'cling' || this.doing === 'descend';
  }

  update(watcher: Watcher, seconds: number): void {
    const away = this.at.distanceTo(watcher.position);
    const alarmed = away < lerp(config.shy[0], config.shy[1], watcher.alarm);
    if (this.onTrunk) this.onBark(watcher, alarmed, seconds);
    else this.onFloor(alarmed, seconds);
  }

  // ------------------------------------------------------------ on the ground

  private onFloor(alarmed: boolean, seconds: number): void {
    const { pose, at } = this;
    if (alarmed && !this.fleeing) {
      this.fleeing = true;
      this.wait = 0;
      this.footOfTree(this.to = new Vector3());
      this.doing = 'run';
    }
    if (this.doing === 'sit') {
      this.wait -= seconds;
      this.speed = 0;
      // Sits up to eat, then noses about on all fours.
      const upright = Math.sin(this.wait * 0.9) > -0.35 ? 1 : 0;
      pose[1] += (0 - pose[1]) * ease(12, seconds);
      pose[2] += (upright - pose[2]) * ease(7, seconds);
      pose[3] += (1 - pose[3]) * ease(5, seconds);
      if (this.wait > 0) return;
      this.doing = 'run';
      if (this.random() < 0.25) {
        this.footOfTree(this.to = new Vector3());
        this.fleeing = true;
      } else this.to = this.nextSpot();
      return;
    }
    forward.subVectors(this.to, at).setY(0);
    const left = forward.length();
    // Runs in bursts with a check between them, unless frightened.
    const burst = this.fleeing || Math.sin(at.x * 2.1 + at.z * 2.7) > -0.75 ? 1 : 0.25;
    this.speed += (config.speed.ground * (this.fleeing ? 1.35 : 0.8) * burst - this.speed) * ease(9, seconds);
    const step = Math.min(this.speed * seconds, left);
    if (left > 0.01) {
      forward.divideScalar(left);
      const [x, z] = [at.x, at.z];
      at.addScaledVector(forward, step);
      // Round the roots, not through them.
      const gap = this.tree.surface(at, probe, out);
      if (gap < 0.09) at.addScaledVector(out, Math.min(0.09 - gap, 4.5 * seconds));
      const floor = this.places.floor(at.x, at.z, probe);
      const before = at.y;
      if (floor && floor.y - at.y > 0.06) {
        // The side of a rock or log: up it first, then on.
        at.set(x, Math.min(at.y + 3 * seconds, floor.y), z);
      } else if (floor) at.y += clamp((floor.y - at.y) * ease(22, seconds), -3 * seconds, 3 * seconds);
      forward.y = clamp((at.y - before) / Math.max(step, 0.005), -0.8, 0.8);
      this.turn.slerp(face(wanted, forward), ease(10, seconds));
    }
    this.gallop(step, seconds);
    if (left - step > 0.02) return;
    if (this.fleeing) {
      this.doing = 'climb';
      this.attached = false;
      this.along = this.tree.nearest(probe.copy(at).setY(at.y + FOOT));
      this.refuge = Math.min(this.along + between(this.random, config.refuge), this.tree.climbEnd);
    } else {
      this.doing = 'sit';
      this.wait = 2.5 + this.random() * 7;
    }
  }

  /** The place beside the trunk on its own side of it. */
  private footOfTree(to: Vector3): void {
    const { foot } = this.tree;
    // Only the angles its spots were found from are known to be clear.
    let best = this.spots[0] as Spot;
    for (const spot of this.spots) if (spot.spot.distanceToSquared(this.at) < best.spot.distanceToSquared(this.at)) best = spot;
    this.angle = best.angle;
    out.set(Math.sin(best.angle), 0, Math.cos(best.angle));
    const floor = this.places.floor(best.spot.x, best.spot.z, probe)?.y ?? this.at.y;
    this.tree.at(this.tree.nearest(probe.set(foot.x, floor + FOOT, foot.z)), here);
    const far = this.tree.bark(here, out) + 0.1;
    to.set(foot.x + out.x * far, floor, foot.z + out.z * far);
  }

  /** Another spot it can get to without going through the tree. */
  private nextSpot(): Vector3 {
    for (let tries = 0; tries < 6; tries++) {
      const { spot } = pick(this.random, this.spots);
      if (spot.distanceTo(this.at) < 0.6) continue;
      if (this.places.clear(probe.copy(this.at).setY(this.at.y + 0.3), goal.copy(spot).setY(spot.y + 0.3), 0.12)) return spot;
    }
    return this.at.clone();
  }

  // ------------------------------------------------------------ on the trunk

  private onBark(watcher: Watcher, alarmed: boolean, seconds: number): void {
    const { tree, at } = this;
    const round = Math.atan2(watcher.position.x - tree.foot.x, watcher.position.z - tree.foot.z) + Math.PI;
    const off = Math.atan2(Math.sin(round - this.angle), Math.cos(round - this.angle));
    if (this.doing !== 'cling' || alarmed) this.wait = config.calm * (0.7 + this.random() * 0.8);
    if (alarmed && this.doing !== 'climb') {
      this.doing = 'climb';
      this.refuge = Math.min(Math.max(this.refuge, this.along + 2.5), tree.climbEnd);
    }
    let [up, sideways] = [0, 0];
    tree.at(this.along, here);
    const radius = tree.bark(here, out.set(Math.sin(this.angle), 0, Math.cos(this.angle)));
    // Takes a proper hold before going anywhere.
    if (!this.attached) up = 0;
    else if (this.doing === 'climb') {
      up = config.speed.trunk * (alarmed ? 1.3 : 1);
      // Keeps the trunk between them.
      if (Math.abs(off) > 0.35 && at.distanceTo(watcher.position) < 9) sideways = Math.sign(off) * 1.1;
      if (this.along >= this.refuge) this.doing = 'cling';
    } else if (this.doing === 'cling') {
      if (Math.abs(off) > 0.8 && at.distanceTo(watcher.position) < 7) sideways = Math.sign(off) * 0.9;
      this.wait -= seconds;
      if (this.wait < 0) {
        this.doing = 'descend';
        this.fleeing = false;
      }
    } else {
      up = -config.speed.trunk * 0.55;
      // Back round to the side it can get off on.
      const home = (this.spots[0] as Spot).angle;
      const turn = Math.atan2(Math.sin(home - this.angle), Math.cos(home - this.angle));
      if (Math.abs(turn) > 0.06) sideways = Math.sign(turn) * Math.min(1, Math.abs(turn) * radius * 3);
    }
    // Eases into and out of every move, and into the turn at the top.
    this.speed += (up - this.speed) * ease(8, seconds);
    this.along = clamp(this.along + this.speed * seconds, 0, tree.climbEnd);
    this.angle += (sideways / radius) * seconds;
    this.placeOnBark(goal);
    const step = goal.distanceTo(at);
    // From the floor onto the bark, and off again, without a jump.
    if (step < 0.05) this.attached = true;
    at.lerp(goal, this.attached ? 1 : Math.min(ease(16, seconds), (4 * seconds) / step));
    const looking = this.doing === 'cling' ? -0.25 : 0;
    forward.set(0, this.doing === 'descend' ? -1 : 1, 0).addScaledVector(normal, looking);
    if (sideways) forward.addScaledVector(probe.set(Math.cos(this.angle), 0, -Math.sin(this.angle)), sideways * (this.doing === 'cling' ? 1.2 : 0.35));
    this.turn.slerp(face(wanted, forward.addScaledVector(normal, -forward.dot(normal)), normal), ease(10, seconds));
    this.gallop(Math.abs(this.speed * seconds) + Math.abs(sideways * seconds), seconds);
    if (this.doing !== 'descend') return;
    const floor = this.places.floor(at.x + normal.x * 0.15, at.z + normal.z * 0.15, probe);
    if (floor && at.y - floor.y > FOOT + 0.06) return;
    if (!floor && this.along > 0.5) return;
    this.doing = 'run';
    this.to = pick(this.random, this.spots).spot;
    const nearest = (this.spots[0] as Spot).spot;
    if (!this.places.clear(probe.copy(at).setY(at.y + 0.2), goal.copy(this.to).setY(this.to.y + 0.3), 0.08)) this.to = nearest;
  }

  /** Writes its place on the bark, and the way the bark faces there to `normal`. */
  private placeOnBark(to: Vector3): void {
    const { tree } = this;
    out.set(Math.sin(this.angle), 0, Math.cos(this.angle));
    const above = tree.bark(tree.at(this.along + 0.12, here), out);
    const below = tree.bark(tree.at(this.along - 0.12, here), out);
    const radius = tree.bark(tree.at(this.along, here), out);
    normal.copy(out).setY((below - above) / 0.24).normalize();
    to.copy(here.centre).addScaledVector(out, radius);
  }

  private gallop(step: number, seconds: number): void {
    const { pose } = this;
    const pace = step / Math.max(seconds, 1e-4);
    pose[0] += (step / 0.3) * Math.PI * 2;
    pose[1] += (clamp(pace / 1.2, 0, 1) - pose[1]) * ease(12, seconds);
    pose[2] += (0 - pose[2]) * ease(12, seconds);
    pose[3] += ((pace > 0.3 ? 0.12 : 0.5) - pose[3]) * ease(6, seconds);
  }
}

/** Places round the foot of a tree, all to one side, so it never has to run round the trunk. */
function findSpots(random: () => number, places: Places, tree: Stem): Spot[] {
  const spots: Spot[] = [];
  const side = random() * Math.PI * 2;
  for (let tries = 0; tries < 24 && spots.length < 8; tries++) {
    const angle = side + (random() - 0.5) * 1.3;
    out.set(Math.sin(angle), 0, Math.cos(angle));
    const wide = tree.bark(tree.at(0.8, here), out);
    const far = wide + 0.7 + random() * config.range;
    const spot = places.floor(tree.foot.x + out.x * far, tree.foot.z + out.z * far, new Vector3());
    const beside = spot && places.floor(tree.foot.x + out.x * (wide + 0.25), tree.foot.z + out.z * (wide + 0.25), goal);
    if (!beside || Math.abs(beside.y - spot.y) > 1.2) continue;
    if (places.clear(probe.copy(spot).setY(spot.y + 0.3), goal.setY(goal.y + 0.3), 0.12)) spots.push({ spot, angle });
  }
  return spots;
}
