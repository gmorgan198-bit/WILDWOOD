import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { branchConfig } from '../data/branches';
import { climbingConfig as config } from '../data/climbing';
import { underConfig } from '../data/under';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { type Limb, type LimbPoint, limbPoint } from '../world/limb';
import type { Junction, LimbIndex } from '../world/limbIndex';
import { pose, spin, type TreeMove } from './treeMove';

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

/** `grab` and `dismount` are the moves on and off; `windUp` loads a leap; `move` is a planned move. */
export type ClimbPhase = 'off' | 'grab' | 'hold' | 'windUp' | 'dismount' | 'move';
export type ClimbExit = 'leap' | 'drop' | 'stand' | 'branch';

const UP = new Vector3(0, 1, 0);
const HEIGHT = config.bodyHeight;

const PASSES = 3;
/** Enough to stop from a scramble. */
const LOOK_AHEAD = 0.7;
/** From the middle of the body to about the paws. */
const BODY_SPAN = 0.22;
/** Furthest a branch in the way may push it round the trunk in one step. On a thin treetop it would snap. */
const MOST_TURN = 0.12;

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
  /** Facing down the trunk. */
  headFirst = false;
  /** The planned move under way in the `move` phase. */
  move: TreeMove | null = null;

  private along = 0;
  private alongSpeed = 0;
  private aroundSpeed = 0;
  private lean = 0;
  private downHeld = 0;
  private stoppedUnder = 0;
  private readonly turned = pose();
  private sideSign = 1;
  private released: Limb | null = null;
  private sinceReleased = 9;
  private readonly here: LimbPoint = limbPoint();
  private readonly beyond: LimbPoint = limbPoint();
  private readonly aside = new Vector3();
  private readonly left = new Vector3();
  /** Distance from the middle of the limb to the bark under the body. */
  private radius = 1;
  /** How much the bark spreads for each metre up and round. Nothing on a round limb. */
  private readonly spread = { up: 0, round: 0 };
  /** The way the bark itself faces, runs up and runs round: `normal`, the axis and `left`, tilted by the spread. */
  private readonly skin = new Vector3();
  private readonly skinUp = new Vector3();
  private readonly skinLeft = new Vector3();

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

  /** @param getOnto tries to move onto a branch, and `getUnder` beneath one. False if there is no clear way. */
  constructor(
    private readonly physics: PhysicsWorld,
    private readonly limbs: LimbIndex,
    private readonly getOnto: (junction: Junction, climber: Climber) => boolean = () => false,
    private readonly getUnder: (junction: Junction, climber: Climber) => boolean = () => false,
  ) {}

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

  /** From a branch, facing its trunk. */
  climbFrom(limb: Limb, centre: Vector3, velocity: Vector3, attitude: Quaternion, rise: number): void {
    this.beginGrab(limb, centre, velocity, attitude, config.grab.fromGround, centre.y + rise);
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
    else if (this.phase === 'move') this.followMove(dt);
    else exit = this.climb(intent, dt);
    // Going onto a branch it keeps the speed it had.
    if (exit !== 'branch') this.velocity.subVectors(this.centre, this.last).divideScalar(dt);
    if (exit) this.release(exit, intent);
    return exit;
  }

  // ------------------------------------------------------------ finding and catching

  private search(centre: Vector3, reach: number, accept: (inwards: Vector3) => boolean): Limb | null {
    let best: Limb | null = null;
    let nearest = reach;
    for (const limb of this.limbs.near(centre)) {
      if (limb.data.kind !== 'trunk' || (limb === this.released && this.sinceReleased < config.grab.pause)) continue;
      const gap = limb.closest(centre, this.onBark, this.direction);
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
    this.alongSpeed = this.aroundSpeed = this.lean = this.downHeld = 0;
    this.headFirst = false;
    limb.closest(centre, this.onBark, this.normal);
    this.along = limb.nearest(this.point.copy(centre).setY(height));
    // Sideways momentum carries a little way round the trunk.
    this.settleFrame();
    const around = MathUtils.clamp(velocity.dot(this.left) * 0.08, -0.15, 0.15);
    this.moveBy(0, around);
    this.clearObstacles();
    this.end.copy(this.barkUnderBody(this.point)).addScaledVector(this.skin, HEIGHT);
    this.face(this.endAttitude);
    this.beginPath(centre, velocity, attitude, seconds, this.skin);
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
    const left = intent.stickX * this.screenSide(intent.viewYaw);
    const junction = this.wantedBranch(left, intent.stickY);
    if (junction && this.getOnto(junction, this)) return 'branch';
    const above = this.branchAbove(left, intent.stickY, dt);
    if (above && this.getUnder(above, this)) return 'branch';
    if (this.maybeFlip(left, intent.stickY, dt)) return null;
    this.steer(left, intent.stickY, intent.sprint, dt);
    this.travel(dt);
    if (intent.stickY < -0.2) this.maybeStepOff();
    return null;
  }

  // ------------------------------------------------------------ branches and turning over

  /** The branch being steered onto, if one is in reach: beside it, or just below. */
  private wantedBranch(left: number, up: number): Junction | null {
    const { steer, side, down } = branchConfig.mount;
    if (Math.hypot(left, up) < steer) return null;
    for (const junction of this.limbs.junctions) {
      if (junction.trunk !== this.limb) continue;
      const angle = Math.atan2(junction.out.dot(this.left), junction.out.dot(this.normal));
      const rise = junction.top.y - this.centre.y;
      const beside = Math.abs(angle) > side.from && Math.abs(angle) < side.to && rise < side.above && rise > -side.below;
      if (beside && left * Math.sign(angle) > steer) return junction;
      if (Math.abs(angle) < down.within && rise < -down.from && rise > -down.to && up < -steer) return junction;
    }
    return null;
  }

  /** The branch it has climbed up to from straight beneath and is still pushing at, if any. Slipping past one doesn't count. */
  private branchAbove(left: number, up: number, dt: number): Junction | null {
    const { within, below, push, hold, still } = underConfig.reach;
    const pushing = !this.headFirst && up > push && Math.abs(left) < up * 0.5 && this.velocity.length() < still;
    this.stoppedUnder = pushing ? this.stoppedUnder + dt : 0;
    if (this.stoppedUnder < hold) return null;
    for (const junction of this.limbs.junctions) {
      if (junction.trunk !== this.limb) continue;
      const angle = Math.atan2(junction.out.dot(this.left), junction.out.dot(this.normal));
      const rise = junction.top.y - this.centre.y;
      if (Math.abs(angle) < within && rise > 0.2 && rise < below + junction.branch.at(junction.exit, this.beyond).radius * 2) return junction;
    }
    return null;
  }

  /** Holding down turns it head-first; pushing up turns it back. */
  private maybeFlip(left: number, up: number, dt: number): boolean {
    const { hold, push, minHeight, back, seconds } = config.flip;
    this.downHeld = up < -push && Math.abs(left) < -up ? this.downHeld + dt : 0;
    const wanted = this.headFirst ? up > back && up > Math.abs(left) : this.downHeld >= hold;
    if (!wanted) return false;
    const floor = this.physics.floorBelow(this.centre.x, this.centre.y, this.centre.z, minHeight);
    if (!this.headFirst && floor !== null) return false;
    const side = [this.sideSign, -this.sideSign].find((way) => this.roomToSwing(way));
    if (side === undefined) return false;
    this.barkUnderBody(this.turned.centre).addScaledVector(this.skin, HEIGHT);
    this.headFirst = !this.headFirst;
    this.lean = 0;
    this.face(this.turned.attitude);
    this.move = spin('flip', this.limb as Limb, seconds, this, this.turned, side, 0);
    this.phase = 'move';
    this.progress = 0;
    this.alongSpeed = this.aroundSpeed = this.forwardSpeed = this.leftSpeed = 0;
    return true;
  }

  /** Whether the front and back can sweep round without meeting another limb. */
  private roomToSwing(way: number): boolean {
    for (const { forward, height, radius } of config.spheres) {
      for (const angle of [0.8, 1.57, 2.35]) {
        this.barkUnderBody(this.point)
          .addScaledVector(this.skin, height)
          .addScaledVector(this.skinUp, forward * Math.cos(angle))
          .addScaledVector(this.skinLeft, forward * Math.sin(angle) * way * (this.headFirst ? -1 : 1));
        if (this.physics.overlapBeside(this.limb as Limb, this.point, radius, this.push) > 0) return false;
      }
    }
    return true;
  }

  private followMove(dt: number): void {
    const move = this.move as TreeMove;
    this.progress = Math.min(this.progress + dt / move.seconds, 1);
    move.at(this.progress, this);
    if (this.progress < 1) return;
    this.phase = 'hold';
    this.move = null;
    this.downHeld = 0;
  }

  /** Angle of the body on the bark: 0 is up the limb. */
  private get heading(): number {
    return this.headFirst ? Math.PI + this.lean : this.lean;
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
      const down = this.headFirst ? (sprint && push > 0.3 ? config.descend.scramble : config.descend.climb) : speed.down;
      wantUp = Math.cos(angle) * strength * (up > 0 ? speed.up : down);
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
    // Head-first, "into the diagonal" is the other way round.
    const target = diagonal * (this.headFirst ? -lean.up : this.alongSpeed >= 0 ? lean.up : -lean.down);
    this.lean = MathUtils.damp(this.lean, target, lean.rate, dt);
  }

  /** Clear bark in the direction of travel, as far as it could matter. */
  private roomAhead(way: number): number {
    const limb = this.limb as Limb;
    const front = config.spheres[way > 0 !== this.headFirst ? 1 : 2];
    if (way === 0) return LOOK_AHEAD;
    this.barkUnderBody(this.point)
      .addScaledVector(this.skin, front.height)
      .addScaledVector(this.skinUp, front.forward * Math.cos(this.heading))
      .addScaledVector(this.skinLeft, front.forward * Math.sin(this.heading));
    const clear = this.physics.roomBeside(limb, this.point, this.direction.copy(this.skinUp).multiplyScalar(way), front.radius, LOOK_AHEAD);
    return way > 0 ? Math.min(clear, Math.max(limb.climbEnd - this.along, 0)) : clear;
  }

  private travel(dt: number): void {
    const before = this.along;
    if (this.alongSpeed !== 0 || this.aroundSpeed !== 0) {
      this.moveBy(this.alongSpeed * dt, this.aroundSpeed * dt);
      const blocked = this.clearObstacles(MOST_TURN);
      if (blocked || (this.alongSpeed > 0 && this.along === before)) {
        this.alongSpeed = MathUtils.clamp((this.along - before) / dt, -Math.abs(this.alongSpeed), Math.abs(this.alongSpeed));
      }
    }
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    this.forwardSpeed = this.alongSpeed * cos + this.aroundSpeed * sin;
    this.leftSpeed = this.aroundSpeed * cos - this.alongSpeed * sin;
    this.barkUnderBody(this.centre).addScaledVector(this.skin, HEIGHT);
    this.face(this.attitude);
  }

  /** Moves over the bark, carrying the outward direction round and along with it. */
  private moveBy(along: number, around: number): void {
    const limb = this.limb as Limb;
    this.along = MathUtils.clamp(this.along + along / Math.hypot(1, this.spread.up), 0, limb.climbEnd);
    this.settleFrame();
    if (around !== 0) {
      this.normal.addScaledVector(this.left, around / (this.radius * Math.hypot(1, this.spread.round)));
      this.settleFrame();
    }
  }

  private settleFrame(): void {
    const limb = this.limb as Limb;
    const { axis } = limb.at(this.along, this.here);
    this.normal.addScaledVector(axis, -this.normal.dot(axis)).normalize();
    this.left.crossVectors(this.normal, axis);
    this.radius = limb.bark(this.here, this.normal);
    if (limb.round) {
      this.spread.up = this.spread.round = 0;
      this.skin.copy(this.normal);
      this.skinUp.copy(axis);
      this.skinLeft.copy(this.left);
      return;
    }
    // Measured across the body's own size, so it lies over small hollows.
    const { spread, skin, skinUp } = this;
    const turn = BODY_SPAN / this.radius;
    spread.round = (this.barkTowards(limb, turn) - this.barkTowards(limb, -turn)) / (2 * BODY_SPAN);
    spread.up = (this.barkAlong(limb, BODY_SPAN) - this.barkAlong(limb, -BODY_SPAN)) / (2 * BODY_SPAN);
    skin.copy(this.normal).addScaledVector(axis, -spread.up).addScaledVector(this.left, -spread.round).normalize();
    skinUp.copy(axis).addScaledVector(skin, -skin.dot(axis)).normalize();
    this.skinLeft.crossVectors(skin, skinUp);
  }

  private barkTowards(limb: Limb, turn: number): number {
    return limb.bark(this.here, this.aside.copy(this.normal).addScaledVector(this.left, turn));
  }

  private barkAlong(limb: Limb, distance: number): number {
    return limb.bark(limb.at(this.along + distance, this.beyond), this.normal);
  }

  private barkUnderBody(out: Vector3): Vector3 {
    return out.copy(this.here.centre).addScaledVector(this.normal, this.radius);
  }

  private face(out: Quaternion): void {
    this.direction.copy(this.skinUp).multiplyScalar(Math.cos(this.heading)).addScaledVector(this.skinLeft, Math.sin(this.heading));
    this.push.crossVectors(this.skin, this.direction);
    out.setFromRotationMatrix(this.basis.makeBasis(this.push, this.skin, this.direction));
  }

  /** Slides over the bark until the body is clear of other branches, turning round it no further than `most` radians. */
  private clearObstacles(most = Infinity): boolean {
    const limb = this.limb as Limb;
    let touched = false;
    for (let pass = 0; pass < PASSES; pass++) {
      let along = 0;
      let around = 0;
      const [cos, sin] = [Math.cos(this.heading), Math.sin(this.heading)];
      for (const { forward, height, radius } of config.spheres) {
        this.barkUnderBody(this.point)
          .addScaledVector(this.skin, height)
          .addScaledVector(this.skinUp, forward * cos)
          .addScaledVector(this.skinLeft, forward * sin);
        const depth = this.physics.overlapBeside(limb, this.point, radius, this.push);
        if (depth <= 0) continue;
        // Only movement over the bark can help, so aim the whole push that way.
        const up = this.push.dot(this.skinUp);
        const side = this.push.dot(this.skinLeft);
        const flat = Math.hypot(up, side);
        if (flat < 0.05) continue;
        const need = Math.min(depth / flat, radius);
        along += (up / flat) * need;
        around += (side / flat) * need;
      }
      if (along === 0 && around === 0) break;
      touched = true;
      const furthest = Math.min(0.05, most * this.radius);
      around = MathUtils.clamp(around, -furthest, furthest);
      most -= Math.abs(around) / this.radius;
      this.moveBy(MathUtils.clamp(along, -0.05, 0.05), around);
    }
    return touched;
  }

  // ------------------------------------------------------------ leaving

  private maybeStepOff(): void {
    const { height, seconds, distance } = this.headFirst ? config.stepOff.headFirst : config.stepOff;
    this.outward.copy(this.normal).setY(0).normalize();
    this.end.copy(this.barkUnderBody(this.point)).addScaledVector(this.outward, distance);
    const floor = this.physics.floorBelow(this.end.x, this.end.y + 0.3, this.end.z, 1.5);
    if (floor === null || this.point.y - floor > height) return;
    this.end.y = floor + HEIGHT;
    this.phase = 'dismount';
    const facing = this.headFirst ? 1 : -1;
    this.exitYaw = Math.atan2(facing * this.outward.x, facing * this.outward.z);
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
    if (exit === 'branch') return;
    const facing = this.headFirst ? 1 : -1;
    if (exit === 'stand') {
      this.velocity.set(0, 0, 0);
      return;
    }
    const out = this.direction.copy(this.normal).setY(0).normalize();
    if (exit === 'drop') {
      this.exitYaw = Math.atan2(facing * out.x, facing * out.z);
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
