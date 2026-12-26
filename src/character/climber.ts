import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { climbingConfig as config } from '../data/climbing';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { type Limb, type LimbPoint, limbPoint } from '../world/limb';
import type { LimbIndex } from '../world/limbIndex';

/** What the player wants while on a tree, as the stick is seen on screen. */
export interface ClimbIntent {
  stickX: number;
  stickY: number;
  /** Direction the camera faces. */
  viewYaw: number;
  sprint: boolean;
  jumpPressed: boolean;
  actionPressed: boolean;
}

/** `grab` and `dismount` are the moves on and off; `windUp` loads a leap. */
export type ClimbPhase = 'off' | 'grab' | 'hold' | 'windUp' | 'dismount';
export type ClimbExit = 'leap' | 'drop' | 'stand';

const UP = new Vector3(0, 1, 0);
const HEIGHT = config.bodyHeight;

const PASSES = 3;
/** Enough to stop from a scramble. */
const LOOK_AHEAD = 0.7;

/**
 * Holds a climber on a limb. Its place is a distance along the limb and a direction
 * out from it, so it can never slip through the bark or drift away from it.
 */
export class Climber {
  phase: ClimbPhase = 'off';
  limb: Limb | null = null;
  /** Middle of the body. The one point that stays continuous through every change. */
  readonly centre = new Vector3();
  readonly attitude = new Quaternion();
  readonly velocity = new Vector3();
  /** Out from the bark under the body. */
  readonly normal = new Vector3();
  /** Speeds in the body's own directions. */
  forwardSpeed = 0;
  leftSpeed = 0;
  /** 0..1 through a grab, wind-up or dismount. */
  progress = 0;
  /** Facing after stepping off or leaping. */
  exitYaw = 0;

  private along = 0;
  private alongSpeed = 0;
  private aroundSpeed = 0;
  private lean = 0;
  private sideSign = 1;
  private released: Limb | null = null;
  private sinceReleased = 9;
  private readonly here: LimbPoint = limbPoint();
  private readonly left = new Vector3();

  // The path of a grab or dismount.
  private duration = 1;
  private settleTime = 1;
  private readonly start = new Vector3();
  private readonly startVelocity = new Vector3();
  private readonly startAttitude = new Quaternion();
  private readonly end = new Vector3();
  private readonly endAttitude = new Quaternion();
  private readonly outward = new Vector3();

  private readonly onBark = new Vector3();
  private readonly direction = new Vector3();
  private readonly point = new Vector3();
  private readonly push = new Vector3();
  private readonly last = new Vector3();
  private readonly basis = new Matrix4();
  private readonly turn = new Quaternion();

  constructor(private readonly physics: PhysicsWorld, private readonly limbs: LimbIndex) {}

  get active(): boolean {
    return this.phase !== 'off';
  }

  tick(dt: number): void {
    this.sinceReleased += dt;
  }

  /** The trunk a standing creature could climb onto, if any. */
  offer(centre: Vector3, yaw: number): Limb | null {
    const { buttonReach, facing } = config.grab;
    return this.search(centre, buttonReach, (inwards) => inwards.x * Math.sin(yaw) + inwards.z * Math.cos(yaw) > facing);
  }

  climbOn(limb: Limb, centre: Vector3, velocity: Vector3, attitude: Quaternion): void {
    this.beginGrab(limb, centre, velocity, attitude, config.grab.fromGround, centre.y - HEIGHT + config.grab.startHeight);
  }

  /** Catches a limb in flight, if the creature is heading into one. */
  catchInAir(centre: Vector3, velocity: Vector3, attitude: Quaternion, wishX: number, wishZ: number): boolean {
    const { airReach, airReachPerSpeed, minSpeed, fromAir } = config.grab;
    const speed = Math.hypot(velocity.x, velocity.z);
    const wish = Math.hypot(wishX, wishZ);
    const limb = this.search(centre, airReach + speed * airReachPerSpeed, (inwards) => {
      const into = velocity.x * inwards.x + velocity.z * inwards.z;
      const steering = wish > 0.3 && (wishX * inwards.x + wishZ * inwards.z) / wish > 0.5;
      return into > minSpeed && (steering || into / speed > 0.8);
    });
    if (!limb) return false;
    const rise = MathUtils.clamp(0.12 + velocity.y * 0.1 + speed * 0.03, -0.35, 0.6);
    // Never so low that the hind legs are left on the ground.
    const floor = this.physics.floorBelow(centre.x, centre.y, centre.z, 1.5);
    const lowest = floor === null ? -Infinity : floor + config.grab.startHeight * 0.85;
    this.beginGrab(limb, centre, velocity, attitude, fromAir, Math.max(centre.y + rise, lowest));
    return true;
  }

  step(intent: ClimbIntent, dt: number): ClimbExit | null {
    this.last.copy(this.centre);
    let exit: ClimbExit | null = null;
    if (this.phase === 'grab') this.followPath(dt, () => { this.phase = 'hold'; });
    else if (this.phase === 'dismount') this.followPath(dt, () => { exit = 'stand'; });
    else exit = this.climb(intent, dt);
    this.velocity.subVectors(this.centre, this.last).divideScalar(dt);
    if (exit) this.release(exit, intent);
    return exit;
  }

  // ------------------------------------------------------------ finding and catching

  private search(centre: Vector3, reach: number, accept: (inwards: Vector3) => boolean): Limb | null {
    let best: Limb | null = null;
    let nearest = reach;
    for (const limb of this.limbs.near(centre)) {
      if (limb.data.kind !== 'trunk' || (limb === this.released && this.sinceReleased < config.grab.pause)) continue;
      const gap = limb.surface(centre, this.onBark, this.direction);
      if (gap >= nearest || limb.nearest(centre) > limb.climbEnd) continue;
      this.direction.y = 0;
      if (!accept(this.direction.normalize().negate())) continue;
      best = limb;
      nearest = gap;
    }
    return best;
  }

  private beginGrab(limb: Limb, centre: Vector3, velocity: Vector3, attitude: Quaternion, seconds: number, height: number): void {
    this.limb = limb;
    this.phase = 'grab';
    this.alongSpeed = this.aroundSpeed = this.lean = 0;
    limb.surface(centre, this.onBark, this.normal);
    this.along = limb.nearest(this.point.copy(centre).setY(height));
    // Sideways momentum carries a little way round the trunk.
    this.settleFrame();
    const around = MathUtils.clamp(velocity.dot(this.left) * 0.08, -0.15, 0.15);
    this.moveBy(0, around);
    this.clearObstacles();
    this.end.copy(this.barkUnderBody(this.point)).addScaledVector(this.normal, HEIGHT);
    this.face(this.endAttitude);
    this.beginPath(centre, velocity, attitude, seconds, this.normal);
  }

  private beginPath(centre: Vector3, velocity: Vector3, attitude: Quaternion, seconds: number, outward: Vector3): void {
    this.centre.copy(centre);
    this.start.copy(centre);
    this.startVelocity.copy(velocity);
    this.startAttitude.copy(attitude);
    this.attitude.copy(attitude);
    this.outward.copy(outward);
    this.duration = seconds;
    this.progress = 0;
    this.forwardSpeed = this.leftSpeed = 0;
    // Arriving fast, the body meets the bark sooner: any later would overshoot into it.
    const gap = this.point.subVectors(centre, this.end).dot(outward);
    const closing = -velocity.dot(outward);
    this.settleTime = closing > 0.01 ? MathUtils.clamp((2.6 * gap) / closing, 0.08, seconds) : seconds;
  }

  /** A smooth curve that leaves at the speed it arrived with and ends at rest. */
  private followPath(dt: number, done: () => void): void {
    this.progress = Math.min(this.progress + dt / this.duration, 1);
    const time = this.progress * this.duration;
    const { start, end, startVelocity, outward } = this;
    const travel = this.point.subVectors(end, start);
    const out = travel.dot(outward);
    const outSpeed = startVelocity.dot(outward);
    travel.addScaledVector(outward, -out);
    const [s, lead] = ease(this.progress);
    const [sOut, leadOut] = ease(Math.min(time / this.settleTime, 1));
    this.centre.copy(start)
      .addScaledVector(travel, s)
      .addScaledVector(startVelocity, lead * this.duration)
      .addScaledVector(outward, out * sOut + outSpeed * (leadOut * this.settleTime - lead * this.duration));
    // The front comes up early, before the body closes on the bark.
    const swing = MathUtils.smoothstep(this.progress, 0, this.phase === 'grab' ? 0.65 : 0.85);
    this.attitude.slerpQuaternions(this.startAttitude, this.endAttitude, swing);
    if (this.progress >= 1) done();
  }

  // ------------------------------------------------------------ climbing

  private climb(intent: ClimbIntent, dt: number): ClimbExit | null {
    if (this.phase === 'windUp') {
      this.progress = Math.min(this.progress + dt / config.leap.windUp, 1);
      this.steer(0, 0, false, dt);
      this.travel(dt);
      return this.progress >= 1 ? 'leap' : null;
    }
    if (intent.actionPressed) return 'drop';
    if (intent.jumpPressed) {
      this.phase = 'windUp';
      this.progress = 0;
    }
    this.steer(intent.stickX * this.screenSide(intent.viewYaw), intent.stickY, intent.sprint, dt);
    this.travel(dt);
    if (intent.stickY < -0.2) this.maybeStepOff();
    return null;
  }

  /** Which way round the trunk is "right" on screen. Holds steady when seen side-on. */
  private screenSide(viewYaw: number): number {
    const facing = -Math.cos(viewYaw) * this.left.x + Math.sin(viewYaw) * this.left.z;
    if (Math.abs(facing) > 0.25) this.sideSign = Math.sign(facing);
    return this.sideSign;
  }

  private steer(left: number, up: number, sprint: boolean, dt: number): void {
    const push = Math.min(Math.hypot(left, up), 1);
    let wantUp = 0;
    let wantLeft = 0;
    if (push > 0.05) {
      const speed = sprint && push > 0.3 ? config.speed.scramble : config.speed.climb;
      const strength = sprint ? 1 : push;
      const angle = Math.atan2(left, up);
      wantUp = Math.cos(angle) * strength * (up > 0 ? speed.up : speed.down);
      wantLeft = Math.sin(angle) * strength * speed.side;
      // Nearly straight means straight.
      if (Math.abs(wantLeft) < Math.abs(wantUp) * 0.12) wantLeft = 0;
      if (Math.abs(wantUp) < Math.abs(wantLeft) * 0.12) wantUp = 0;
    }
    const { accelerate, stop } = config;
    const close = (now: number, want: number): number => {
      const { rate, max } = Math.abs(want) > Math.abs(now) ? accelerate : stop;
      if (want === 0 && Math.abs(now) < 0.03) return 0;
      return now + MathUtils.clamp((want - now) * rate, -max, max) * dt;
    };
    // Eases to a stop at the top or below a branch instead of running into it.
    const next = close(this.alongSpeed, wantUp);
    const limit = Math.sqrt(2 * config.stopEarly * this.roomAhead(Math.sign(next)));
    this.alongSpeed = MathUtils.clamp(next, -limit, limit);
    this.aroundSpeed = close(this.aroundSpeed, wantLeft);

    // Points into a diagonal, but stays upright when going straight round.
    const total = Math.hypot(this.alongSpeed, this.aroundSpeed);
    const { lean } = config;
    const diagonal = total > 0.05 ? (2 * Math.abs(this.alongSpeed) * this.aroundSpeed) / (total * total) : 0;
    const target = diagonal * (this.alongSpeed >= 0 ? lean.up : -lean.down);
    this.lean = MathUtils.damp(this.lean, target, lean.rate, dt);
  }

  /** Clear bark in the direction of travel, as far as it could matter. */
  private roomAhead(way: number): number {
    const limb = this.limb as Limb;
    const front = config.spheres[way > 0 ? 1 : 2];
    if (way === 0) return LOOK_AHEAD;
    this.barkUnderBody(this.point)
      .addScaledVector(this.normal, front.height)
      .addScaledVector(this.here.axis, front.forward * Math.cos(this.lean))
      .addScaledVector(this.left, front.forward * Math.sin(this.lean));
    const clear = this.physics.roomBeside(limb, this.point, this.direction.copy(this.here.axis).multiplyScalar(way), front.radius, LOOK_AHEAD);
    return way > 0 ? Math.min(clear, Math.max(limb.climbEnd - this.along, 0)) : clear;
  }

  private travel(dt: number): void {
    const before = this.along;
    if (this.alongSpeed !== 0 || this.aroundSpeed !== 0) {
      this.moveBy(this.alongSpeed * dt, this.aroundSpeed * dt);
      const blocked = this.clearObstacles();
      if (blocked || (this.alongSpeed > 0 && this.along === before)) {
        this.alongSpeed = MathUtils.clamp((this.along - before) / dt, -Math.abs(this.alongSpeed), Math.abs(this.alongSpeed));
      }
    }
    const cos = Math.cos(this.lean);
    const sin = Math.sin(this.lean);
    this.forwardSpeed = this.alongSpeed * cos + this.aroundSpeed * sin;
    this.leftSpeed = this.aroundSpeed * cos - this.alongSpeed * sin;
    this.barkUnderBody(this.centre).addScaledVector(this.normal, HEIGHT);
    this.face(this.attitude);
  }

  /** Moves over the bark, carrying the outward direction round and along with it. */
  private moveBy(along: number, around: number): void {
    const limb = this.limb as Limb;
    this.along = MathUtils.clamp(this.along + along, 0, limb.climbEnd);
    this.settleFrame();
    if (around !== 0) {
      this.normal.addScaledVector(this.left, around / this.here.radius);
      this.settleFrame();
    }
  }

  private settleFrame(): void {
    const { axis } = (this.limb as Limb).at(this.along, this.here);
    this.normal.addScaledVector(axis, -this.normal.dot(axis)).normalize();
    this.left.crossVectors(this.normal, axis);
  }

  private barkUnderBody(out: Vector3): Vector3 {
    return out.copy(this.here.centre).addScaledVector(this.normal, this.here.radius);
  }

  private face(out: Quaternion): void {
    this.direction.copy(this.here.axis).multiplyScalar(Math.cos(this.lean)).addScaledVector(this.left, Math.sin(this.lean));
    this.push.crossVectors(this.normal, this.direction);
    out.setFromRotationMatrix(this.basis.makeBasis(this.push, this.normal, this.direction));
  }

  /** Slides over the bark until the body is clear of other branches. */
  private clearObstacles(): boolean {
    const limb = this.limb as Limb;
    let touched = false;
    for (let pass = 0; pass < PASSES; pass++) {
      let along = 0;
      let around = 0;
      const [cos, sin] = [Math.cos(this.lean), Math.sin(this.lean)];
      for (const { forward, height, radius } of config.spheres) {
        this.barkUnderBody(this.point)
          .addScaledVector(this.normal, height)
          .addScaledVector(this.here.axis, forward * cos)
          .addScaledVector(this.left, forward * sin);
        const depth = this.physics.overlapBeside(limb, this.point, radius, this.push);
        if (depth <= 0) continue;
        // Only movement over the bark can help, so aim the whole push that way.
        const up = this.push.dot(this.here.axis);
        const side = this.push.dot(this.left);
        const flat = Math.hypot(up, side);
        if (flat < 0.05) continue;
        const need = Math.min(depth / flat, radius);
        along += (up / flat) * need;
        around += (side / flat) * need;
      }
      if (along === 0 && around === 0) break;
      touched = true;
      this.moveBy(MathUtils.clamp(along, -0.05, 0.05), MathUtils.clamp(around, -0.05, 0.05));
    }
    return touched;
  }

  // ------------------------------------------------------------ leaving

  private maybeStepOff(): void {
    const { height, seconds, distance } = config.stepOff;
    this.outward.copy(this.normal).setY(0).normalize();
    this.end.copy(this.barkUnderBody(this.point)).addScaledVector(this.outward, distance);
    const floor = this.physics.floorBelow(this.end.x, this.end.y + 0.3, this.end.z, 1.5);
    if (floor === null || this.point.y - floor > height) return;
    this.end.y = floor + HEIGHT;
    this.phase = 'dismount';
    this.exitYaw = Math.atan2(-this.outward.x, -this.outward.z);
    this.endAttitude.setFromAxisAngle(UP, this.exitYaw);
    this.turn.copy(this.attitude);
    this.beginPath(this.start.copy(this.centre), this.velocity, this.turn, seconds, this.outward);
  }

  /** Leaves the limb. `velocity` and `exitYaw` say how. */
  private release(exit: ClimbExit, intent: ClimbIntent): void {
    this.released = this.limb;
    this.sinceReleased = 0;
    this.phase = 'off';
    this.limb = null;
    this.forwardSpeed = this.leftSpeed = 0;
    if (exit === 'stand') {
      this.velocity.set(0, 0, 0);
      return;
    }
    const out = this.direction.copy(this.normal).setY(0).normalize();
    if (exit === 'drop') {
      this.exitYaw = Math.atan2(-out.x, -out.z);
      this.velocity.set(out.x * config.drop.out, 0, out.z * config.drop.out);
      return;
    }
    // Towards the stick, as far as the trunk allows, and otherwise straight out.
    const { viewYaw, stickX, stickY } = intent;
    const wish = this.push.set(
      Math.sin(viewYaw) * stickY - Math.cos(viewYaw) * stickX, 0, Math.cos(viewYaw) * stickY + Math.sin(viewYaw) * stickX);
    const away = wish.dot(out);
    if (away < 0.35) wish.addScaledVector(out, 0.35 - away);
    if (Math.hypot(stickX, stickY) < 0.3 || wish.length() < 0.4) wish.copy(out);
    wish.normalize();
    // Always twists round one shoulder, never straight over backwards.
    const side = wish.x * out.z - wish.z * out.x;
    if (Math.abs(side) < 0.2) wish.applyAxisAngle(UP, side >= 0 ? 0.2 : -0.2);
    this.exitYaw = Math.atan2(wish.x, wish.z);
    this.velocity.copy(wish).multiplyScalar(config.leap.out).setY(config.leap.up);
  }
}

/** Share of the distance covered, and how much of the starting speed is still felt. */
function ease(t: number): [number, number] {
  return [t * t * (3 - 2 * t), t * (1 - t) * (1 - t)];
}
