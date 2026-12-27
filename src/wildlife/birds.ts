import { MathUtils, Quaternion, Vector3 } from 'three';
import { type Coat, wildlifeConfig } from '../data/wildlife';
import { between, type Dweller, ease, face, pick, type Watcher } from './animal';
import type { Places } from './places';

const config = wildlifeConfig.birds;
const { clamp, lerp, smoothstep } = MathUtils;
const ROOM = 0.16;
/** Share of a flight at each end that is over the perch itself. */
const NEAR_END = 0.03;

const [point, next, wanted, level] = [new Vector3(), new Vector3(), new Quaternion(), new Vector3()];

/**
 * A small bird with a few favourite places. It rests, looks about and pecks, then flies to
 * another of them, and sooner when the creature comes near.
 * Pose: wing angle, how folded they are, head pitch, legs tucked.
 */
export class Bird implements Dweller {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly pose: [number, number, number, number] = [0, 1, 0, 0];
  readonly size = config.size;
  readonly coat: Coat;
  awake = false;
  grown = 0;
  flying = false;
  private spots: readonly Vector3[] = [];
  private spot = new Vector3();
  private rest: number;
  private look = 0;
  private balk = 0;
  private yaw: number;
  private peck = 0;
  private hop = 1;
  private readonly hopFrom = new Vector3();
  private readonly hopTo = new Vector3();
  // The flight: two curves meeting at the top.
  private readonly path = [new Vector3(), new Vector3(), new Vector3(), new Vector3()] as const;
  private along = 0;
  private seconds = 1;
  private length = 1;
  private beat: number;

  constructor(private readonly random: () => number, private readonly places: Places) {
    this.coat = pick(random, config.coats);
    this.rest = between(random, config.rest);
    this.yaw = random() * 6.28;
    this.beat = random() * 6;
    face(this.turn, level.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)));
  }

  settle(x: number, z: number): boolean {
    const spots = findSpots(this.random, this.places, x, z);
    if (spots.length < 5) return false;
    this.spots = spots;
    this.spot = pick(this.random, spots);
    this.at.copy(this.spot);
    this.flying = false;
    this.hop = 1;
    // One of them is on its way before long.
    this.rest = between(this.random, config.rest) * 0.5;
    return true;
  }

  update(watcher: Watcher, seconds: number): void {
    if (this.flying) this.fly(seconds);
    else this.sit(watcher, seconds);
  }

  private sit(watcher: Watcher, seconds: number): void {
    const { pose, random } = this;
    const away = this.at.distanceTo(watcher.position);
    this.rest -= seconds;
    this.balk -= seconds;
    if (away < lerp(config.shy[0], config.shy[1], watcher.alarm)) {
      if (this.balk < 0 && this.takeOff(watcher)) return;
      // Found no way out, so looks again in a moment.
      if (this.balk < 0) this.balk = 0.25;
    } else if (this.rest < 0 && !this.takeOff(watcher)) this.rest = 3;
    this.look -= seconds;
    if (this.look < 0) {
      // Small birds move in quick starts with stillness between.
      this.look = 0.35 + random() ** 2 * 2.6;
      const chance = random();
      if (chance < 0.3) this.peck = 1;
      else if (chance < 0.62) this.startHop();
      else this.yaw += (random() - 0.5) * 1.7;
    }
    this.peck = Math.max(0, this.peck - seconds * 2.6);
    if (this.hop < 1) {
      this.hop = Math.min(1, this.hop + seconds * 5.5);
      this.at.lerpVectors(this.hopFrom, this.hopTo, this.hop);
      this.at.y += Math.sin(Math.PI * this.hop) * 0.05;
    }
    pose[0] += (0 - pose[0]) * ease(14, seconds);
    pose[1] += (1 - pose[1]) * ease(9, seconds);
    pose[2] = Math.sin(Math.PI * this.peck) * 1.1;
    pose[3] += (0 - pose[3]) * ease(12, seconds);
    level.set(Math.sin(this.yaw), -pose[2] * 0.55 + 0.12, Math.cos(this.yaw));
    this.turn.slerp(face(wanted, level), ease(16, seconds));
  }

  /** A hop or two about the place it is in, never off it. */
  private startHop(): void {
    this.yaw += (this.random() - 0.5) * 1.2;
    const far = 0.08 + this.random() * 0.1;
    const [x, z] = [this.at.x + Math.sin(this.yaw) * far, this.at.z + Math.cos(this.yaw) * far];
    if (Math.hypot(x - this.spot.x, z - this.spot.z) > 0.5 || !this.places.floor(x, z, next) || Math.abs(next.y - this.at.y) > 0.06 || !this.places.outside(next, 0.1)
      || !this.places.clear(point.copy(this.at).setY(this.at.y + 0.16), level.copy(next).setY(next.y + 0.16), 0.08)) return;
    this.hopFrom.copy(this.at);
    this.hopTo.copy(next);
    this.hop = 0;
  }

  private takeOff(watcher: Watcher): boolean {
    const { at, random, path } = this;
    for (let tries = 0; tries < 5; tries++) {
      const to = pick(random, this.spots);
      const far = to.distanceTo(at);
      if (far < 3 || to.distanceTo(watcher.position) < 7 || to.distanceTo(watcher.position) < at.distanceTo(watcher.position)) continue;
      // Up and over in the middle, so it clears the ferns and any rise.
      path[0].copy(at).setY(at.y + 0.05);
      path[3].copy(to).setY(to.y + 0.02);
      const top = Math.max(at.y, to.y) + 0.5 + far * (0.05 + random() * 0.08);
      const aside = (random() - 0.5) * far * 0.35;
      const [dx, dz] = [(to.x - at.x) / far, (to.z - at.z) / far];
      path[1].set(lerp(at.x, to.x, 0.16) - dz * aside, top, lerp(at.z, to.z, 0.16) + dx * aside);
      path[2].set(lerp(at.x, to.x, 0.84) - dz * aside * 0.6, top - 0.1, lerp(at.z, to.z, 0.84) + dx * aside * 0.6);
      if (!this.pathClear()) continue;
      this.spot = to;
      this.flying = true;
      this.along = 0;
      this.hop = 1;
      this.peck = 0;
      this.seconds = this.length / config.speed + 0.4;
      return true;
    }
    return false;
  }

  private pathClear(): boolean {
    // Short enough steps that the curve never strays far from them.
    const steps = Math.max(10, Math.ceil(this.path[0].distanceTo(this.path[3]) * 1.6));
    this.curve(NEAR_END, point);
    this.length = 0;
    for (let i = 1; i <= steps + 2; i++) {
      // Two smaller steps at each end, where it is close over its perch.
      const t = i === 1 ? NEAR_END * 2 : i > steps ? 1 - NEAR_END * (steps + 3 - i) : lerp(NEAR_END * 2, 1 - NEAR_END * 3, (i - 1) / (steps - 1));
      this.curve(t, next);
      if (!this.places.clear(point, next, i < 3 || i > steps ? 0.05 : ROOM)) return false;
      this.length += point.distanceTo(next);
      point.copy(next);
    }
    return true;
  }

  private curve(t: number, out: Vector3): Vector3 {
    const [a, b, c, d] = this.path;
    const u = 1 - t;
    return out.set(0, 0, 0).addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t);
  }

  private fly(seconds: number): void {
    const { pose } = this;
    this.along = Math.min(1, this.along + seconds / this.seconds);
    const t = this.along;
    // A spring off the perch, and slowing to land.
    const eased = MathUtils.lerp(t, smoothstep(t, 0, 1), 0.6);
    this.curve(clamp(eased, 0, 1), this.at);
    this.curve(clamp(eased + 0.03, 0, 1), next).sub(this.at);
    const landing = smoothstep(t, 0.78, 0.97);
    if (next.lengthSq() > 1e-6) {
      this.yaw = Math.atan2(next.x, next.z);
      level.set(next.x, 0, next.z).normalize();
      // Rears up to brake.
      level.y = lerp(clamp(next.y / Math.max(Math.hypot(next.x, next.z), 0.02), -0.6, 1.1), 0.9, landing);
    }
    this.turn.slerp(face(wanted, level), ease(9, seconds));
    // Beats in bursts, with a short closed-wing bound between them, except when working hard.
    this.beat += seconds * config.wingbeats * Math.PI * 2;
    const bound = Math.sin(t * this.seconds * 7) > 0.45 && t > 0.2 && t < 0.75 ? 1 : 0;
    pose[0] = Math.sin(this.beat) * 1.05 * (1 - pose[1]) + 0.15;
    pose[1] += ((bound ? 0.9 : 0) - pose[1]) * ease(24, seconds);
    pose[2] += (-landing * 0.5 - pose[2]) * ease(12, seconds);
    pose[3] += ((t < 0.1 || t > 0.85 ? 0 : 1) - pose[3]) * ease(12, seconds);
    if (t < 1) return;
    this.flying = false;
    this.at.copy(this.spot);
    this.rest = between(this.random, config.rest);
    this.look = 0.4;
  }
}

/** A bird's favourite places: branches where there are some, and open ground, rocks and logs. */
function findSpots(random: () => number, places: Places, x: number, z: number): Vector3[] {
  const perches = places.perches(x, z, config.territory);
  const spots: Vector3[] = [];
  for (let tries = 0; tries < 40 && spots.length < config.spots; tries++) {
    if (perches.length && random() < 0.55) {
      spots.push(...perches.splice(Math.floor(random() * perches.length), 1));
      continue;
    }
    const [far, angle] = [Math.sqrt(random()) * config.territory, random() * Math.PI * 2];
    const spot = places.floor(x + Math.sin(angle) * far, z + Math.cos(angle) * far, new Vector3());
    // Not up against a trunk, and with room to open its wings.
    if (spot && places.outside(spot, 0.3) && places.clear(point.copy(spot).setY(spot.y + 0.3), next.copy(spot).setY(spot.y + 0.7), 0.24)) spots.push(spot);
  }
  return spots;
}
