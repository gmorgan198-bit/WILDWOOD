import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { climbingConfig as config } from '../data/climbing';
import { movementConfig } from '../data/movement';
import { rockConfig as rock } from '../data/rocks';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { Rock } from '../world/rock';
import type { ClimbIntent, ClimbPhase } from './climber';
import { pose, spin, type TreeMove } from './treeMove';

const HEIGHT = config.bodyHeight;
const UP = new Vector3(0, 1, 0);
const { spheres: standing } = movementConfig.body;

export type RockExit = 'leap' | 'drop' | 'stand';

/**
 * Climbing on rock of any shape. Trees are climbed by distance along a trunk; rock has no such
 * line, so here the middle of the body follows a smoothed distance to the rock, felt for at
 * several places round it. That carries it round corners and over lips and bumps, while the paws
 * reach for the rock itself. Speeds, controls and grips are the ones for trees.
 */
export class RockClimber {
  phase: ClimbPhase = 'off';
  limb: Rock | null = null;
  readonly centre = new Vector3();
  readonly attitude = new Quaternion();
  readonly velocity = new Vector3();
  /** Out from the rock under the body, smoothed. */
  readonly normal = new Vector3();
  forwardSpeed = 0;
  leftSpeed = 0;
  progress = 0;
  exitYaw = 0;
  headFirst = false;
  move: TreeMove | null = null;

  private readonly rock: Rock;
  /** Along the rock, the way that is "up" for the stick. Straight up on a face, carried along over the top. */
  private readonly ahead = new Vector3();
  private readonly left = new Vector3();
  private aheadSpeed = 0;
  private aroundSpeed = 0;
  private lean = 0;
  private lift = 0;
  private downHeld = 0;
  private letGoFor = 0;
  private sideSign = 1;
  private sinceReleased = 9;
  /** Seconds left of going over an edge by itself, and then whether the stick has been let go since. */
  private over = 0;
  private freed = true;

  // The path of a grab or of standing up.
  private duration = 1;
  private settleTime = 1;
  private readonly start = new Vector3();
  private readonly startVelocity = new Vector3();
  private readonly startAttitude = new Quaternion();
  private readonly end = new Vector3();
  private readonly endAttitude = new Quaternion();
  private readonly outward = new Vector3();

  private readonly turned = pose();
  private readonly found = new Vector3();
  private readonly facing = new Vector3();
  private readonly felt = new Vector3();
  private readonly point = new Vector3();
  private readonly spot = new Vector3();
  private readonly push = new Vector3();
  private readonly forward = new Vector3();
  private readonly aside = new Vector3();
  private readonly last = new Vector3();
  private readonly basis = new Matrix4();
  private readonly turn = new Quaternion();

  constructor(private readonly physics: PhysicsWorld) {
    this.rock = new Rock(physics);
  }

  get active(): boolean {
    return this.phase !== 'off';
  }

  /** The way to look: into the rock on a face, and the way it is going on over the top. */
  get lookYaw(): number {
    return Math.atan2(this.ahead.x * Math.max(this.normal.y, 0) - this.normal.x, this.ahead.z * Math.max(this.normal.y, 0) - this.normal.z);
  }

  tick(dt: number): void {
    this.sinceReleased += dt;
  }

  // ------------------------------------------------------------ getting on

  /** Climbs onto rock in front, or over an edge just ahead, if `take` is set. True if there is any. */
  offer(centre: Vector3, yaw: number, velocity: Vector3, attitude: Quaternion, take: boolean): boolean {
    const { buttonReach, facing, fromGround, startHeight } = config.grab;
    const inwards = (): number => -(this.facing.x * Math.sin(yaw) + this.facing.z * Math.cos(yaw));
    if (this.rock.surface(centre, this.found, this.facing) >= buttonReach) return false;
    // Standing on rock, the nearest of it is underfoot, so it also looks in front.
    for (const [far, high] of rock.look) {
      this.point.set(centre.x + Math.sin(yaw) * far, centre.y + high, centre.z + Math.cos(yaw) * far);
      const gap = this.rock.surface(this.point, this.found, this.facing);
      if (far + gap >= buttonReach || !this.steepHere() || inwards() <= facing || !this.goesOn(centre, rock.least.ground)) continue;
      return !take || this.beginGrab(centre, velocity, attitude, fromGround, centre.y - HEIGHT + startHeight);
    }
    return this.edgeAhead(centre, yaw) && (!take || this.beginOver(centre, attitude, yaw));
  }

  /** From the surface of the water. */
  offerFromWater(centre: Vector3, yaw: number, velocity: Vector3, attitude: Quaternion, take: boolean): boolean {
    const { buttonReach, fromGround } = config.grab;
    if (this.rock.surface(this.spot.copy(centre).addScaledVector(UP, rock.fromWater), this.found, this.facing) > buttonReach || !this.steepHere()) return false;
    if (-(this.facing.x * Math.sin(yaw) + this.facing.z * Math.cos(yaw)) < 0 || !this.goesOn(centre, rock.least.ground)) return false;
    return !take || this.beginGrab(centre, velocity, attitude, fromGround, centre.y + rock.fromWater);
  }

  /** Catches rock in flight, if it is heading into some and would not clear it. */
  catchInAir(centre: Vector3, velocity: Vector3, attitude: Quaternion, wishX: number, wishZ: number): boolean {
    const { airReach, airReachPerSpeed, minSpeed, fromAir, pause } = config.grab;
    if (this.sinceReleased < pause) return false;
    const speed = Math.hypot(velocity.x, velocity.z);
    const gap = this.rock.surface(centre, this.found, this.facing);
    if (gap > airReach + speed * airReachPerSpeed || !this.steepHere()) return false;
    const flat = Math.hypot(this.facing.x, this.facing.z);
    const into = -(velocity.x * this.facing.x + velocity.z * this.facing.z) / flat;
    const wish = Math.hypot(wishX, wishZ);
    const steering = wish > 0.3 && -(wishX * this.facing.x + wishZ * this.facing.z) / (wish * flat) > 0.5;
    // Up against uneven rock it glances off it, so steering in is enough.
    if (!(steering && gap < airReach) && (into <= minSpeed || into / speed <= 0.8)) return false;
    const { riseGravity } = movementConfig.jump;
    const clears = velocity.y > 0 ? (velocity.y * velocity.y) / (2 * riseGravity) : 0;
    if (!this.goesOn(centre, Math.max(rock.least.air, clears + 0.1))) return false;
    const rise = MathUtils.clamp(0.12 + velocity.y * 0.1 + speed * 0.03, -0.35, 0.6);
    const floor = this.physics.floorBelow(centre.x, centre.y, centre.z, 1.5);
    const lowest = floor === null ? -Infinity : floor + config.grab.startHeight * 0.85;
    return this.beginGrab(centre, velocity, attitude, fromAir, Math.max(centre.y + rise, lowest));
  }

  /** Whether the rock last found is steep enough to cling to, and not a ceiling. */
  private steepHere(): boolean {
    return this.facing.y < rock.steep && this.facing.y > -0.7;
  }

  /** Whether the rock last found goes on this far above the soles. */
  private goesOn(centre: Vector3, rise: number): boolean {
    const flat = Math.max(Math.hypot(this.facing.x, this.facing.z), 0.01);
    const [x, z] = [this.found.x - (this.facing.x / flat) * 0.3, this.found.z - (this.facing.z / flat) * 0.3];
    this.spot.set(x, centre.y - HEIGHT + rise, z);
    if (this.rock.surface(this.spot, this.aside, this.push) < 0.05) return true;
    // A cleft or a lean at that height: rock a little further in still counts.
    this.spot.x -= (this.facing.x / flat) * 0.3;
    this.spot.z -= (this.facing.z / flat) * 0.3;
    return this.rock.surface(this.spot, this.aside, this.push) < 0.05;
  }

  /** Whether standing here it faces a drop with rock to climb down. */
  private edgeAhead(centre: Vector3, yaw: number): boolean {
    const { reach, drop } = rock.over;
    const feet = centre.y - HEIGHT;
    const [x, z] = [Math.sin(yaw), Math.cos(yaw)];
    for (const far of reach) {
      const floor = this.physics.floorBelow(centre.x + x * far, feet + 0.25, centre.z + z * far, 0.25 + drop);
      if (floor !== null) continue;
      // The face below the edge must be rock too, and lean away from where it stands.
      const gap = this.rock.surface(this.spot.set(centre.x + x * far, feet - 0.45, centre.z + z * far), this.found, this.facing);
      return gap < 0.6 && this.steepHere() && this.facing.x * x + this.facing.z * z > 0.2;
    }
    return false;
  }

  private beginGrab(centre: Vector3, velocity: Vector3, attitude: Quaternion, seconds: number, height: number): boolean {
    this.reset();
    this.centre.copy(centre).setY(height);
    this.normal.copy(this.facing);
    if (this.rock.surface(this.centre, this.found, this.facing) < 1.2) this.normal.copy(this.facing);
    this.ahead.copy(UP);
    this.settleFrame(1);
    // Sideways momentum carries a little way along the rock.
    this.centre.addScaledVector(this.left, MathUtils.clamp(velocity.dot(this.left) * 0.08, -0.15, 0.15));
    for (let i = 0; i < 10; i++) {
      this.feel();
      this.normal.lerp(this.felt, 0.5).normalize();
      this.settleFrame(1);
      this.centre.addScaledVector(this.normal, HEIGHT + this.lift - this.gapHere);
      this.clearObstacles();
      this.lift = MathUtils.clamp(this.lift + this.tooClose() * 0.7, 0, rock.lift.most);
    }
    if (this.normal.y > 0.75 || this.normal.y < -0.75 || Math.abs(this.gapHere - HEIGHT - this.lift) > 0.12 || this.centre.distanceTo(centre) > 1.5) {
      this.phase = 'off';
      this.limb = null;
      return false;
    }
    this.end.copy(this.centre);
    this.face(this.endAttitude);
    this.phase = 'grab';
    this.beginPath(centre, velocity, attitude, seconds, this.normal);
    return true;
  }

  /** From standing at an edge, over it and down head first, as one movement along the rock. */
  private beginOver(centre: Vector3, attitude: Quaternion, yaw: number): boolean {
    this.reset();
    this.centre.copy(centre);
    this.attitude.copy(attitude);
    this.normal.copy(UP).applyQuaternion(attitude);
    this.ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.settleFrame(0);
    this.headFirst = true;
    this.over = rock.over.longest;
    this.freed = false;
    this.phase = 'hold';
    return true;
  }

  private reset(): void {
    this.limb = this.rock;
    this.move = null;
    this.aheadSpeed = this.aroundSpeed = this.forwardSpeed = this.leftSpeed = 0;
    this.lean = this.lift = this.downHeld = this.letGoFor = this.over = this.progress = 0;
    this.headFirst = false;
    this.freed = true;
  }

  // ------------------------------------------------------------ each step

  step(intent: ClimbIntent, dt: number): RockExit | null {
    this.last.copy(this.centre);
    let exit: RockExit | null = null;
    if (this.phase === 'grab') this.followPath(dt, () => { this.phase = 'hold'; });
    else if (this.phase === 'dismount') this.followPath(dt, () => { exit = 'stand'; });
    else if (this.phase === 'move') this.followMove(dt);
    else exit = this.climb(intent, dt);
    this.velocity.subVectors(this.centre, this.last).divideScalar(dt);
    if (exit) this.release(exit, intent);
    return exit;
  }

  private climb(intent: ClimbIntent, dt: number): RockExit | null {
    if (this.phase === 'windUp') {
      this.progress = Math.min(this.progress + dt / config.leap.windUp, 1);
      this.steer(0, 0, false, dt);
      this.travel(dt);
      return this.progress >= 1 ? 'leap' : null;
    }
    // The press that starts it over an edge is not one to let go.
    if (intent.actionPressed && this.over < rock.over.longest - 0.2) return 'drop';
    if (intent.jumpPressed) {
      this.phase = 'windUp';
      this.progress = 0;
      this.over = 0;
    }
    if (this.over > 0) {
      // Over the edge by itself, until it hangs on the face.
      this.over -= dt;
      if (this.normal.y < 0.3) this.over = 0;
      this.steer(0, -1, false, dt, rock.over.speed);
      this.travel(dt);
      return null;
    }
    const left = intent.stickX * this.screenSide(intent.viewYaw);
    if (Math.hypot(left, intent.stickY) < 0.2 || intent.stickY < -0.2) this.freed = true;
    const up = this.freed ? intent.stickY : 0;
    if (this.maybeFlip(left, up, dt)) return null;
    this.steer(left, up, intent.sprint, dt);
    this.travel(dt);
    if (this.phase !== 'hold') return null;
    if (this.maybeStand(left, up, dt)) return null;
    if (up < -0.2) return this.maybeStepOff();
    return null;
  }

  /** The same feel as on a trunk. */
  private steer(left: number, up: number, sprint: boolean, dt: number, pace = 0): void {
    const push = Math.min(Math.hypot(left, up), 1);
    let [wantUp, wantLeft] = [0, 0];
    if (push > 0.05) {
      const fast = sprint && push > 0.3;
      const speed = fast ? config.speed.scramble : config.speed.climb;
      const strength = sprint ? 1 : push;
      const angle = Math.atan2(left, up);
      const down = this.headFirst ? (fast ? config.descend.scramble : config.descend.climb) : speed.down;
      wantUp = Math.cos(angle) * strength * (pace || (up > 0 ? speed.up : down));
      wantLeft = Math.sin(angle) * strength * speed.side;
      if (Math.abs(wantLeft) < Math.abs(wantUp) * 0.12) wantLeft = 0;
      if (Math.abs(wantUp) < Math.abs(wantLeft) * 0.12) wantUp = 0;
    }
    const { accelerate, stop, lean } = config;
    const close = (now: number, want: number): number => {
      const { rate, max } = Math.abs(want) > Math.abs(now) ? accelerate : stop;
      if (want === 0 && Math.abs(now) < 0.03) return 0;
      return now + MathUtils.clamp((want - now) * rate, -max, max) * dt;
    };
    this.aheadSpeed = close(this.aheadSpeed, wantUp);
    this.aroundSpeed = close(this.aroundSpeed, wantLeft);
    const total = Math.hypot(this.aheadSpeed, this.aroundSpeed);
    const diagonal = total > 0.05 ? (2 * Math.abs(this.aheadSpeed) * this.aroundSpeed) / (total * total) : 0;
    const target = diagonal * (this.headFirst ? -lean.up : this.aheadSpeed >= 0 ? lean.up : -lean.down);
    this.lean = MathUtils.damp(this.lean, target, lean.rate, dt);
  }

  private get heading(): number {
    return this.headFirst ? Math.PI + this.lean : this.lean;
  }

  private screenSide(viewYaw: number): number {
    const facing = -Math.cos(viewYaw) * this.left.x + Math.sin(viewYaw) * this.left.z;
    if (Math.abs(facing) > 0.25) this.sideSign = Math.sign(facing);
    return this.sideSign;
  }

  /** Moves along the rock, and settles to lie on it where it has got to. */
  private travel(dt: number): void {
    const from = this.point.copy(this.centre).clone();
    this.centre.addScaledVector(this.ahead, this.aheadSpeed * dt).addScaledVector(this.left, this.aroundSpeed * dt);
    this.feel();
    // The body turns a little behind the rock, so that small steps in it are smoothed out.
    this.normal.lerp(this.felt, 1 - Math.exp(-rock.turnRate * dt)).normalize();
    this.settleFrame(dt);
    const close = this.tooClose();
    const { up, down, most } = rock.lift;
    const wanted = MathUtils.clamp(this.lift + close, 0, most);
    this.lift = MathUtils.damp(this.lift, close > 0 ? wanted : Math.max(this.lift + close, 0), close > 0 ? up : down, dt);
    const off = MathUtils.clamp(HEIGHT + this.lift - this.gapHere, -rock.follow * dt, rock.follow * dt);
    this.centre.addScaledVector(this.felt, off);
    if (this.clearObstacles()) {
      // Something else is in the way: keep only the speed it really has.
      const gone = this.push.subVectors(this.centre, from).divideScalar(dt);
      const [a, b] = [gone.dot(this.ahead), gone.dot(this.left)];
      this.aheadSpeed = MathUtils.clamp(a, -Math.abs(this.aheadSpeed), Math.abs(this.aheadSpeed));
      this.aroundSpeed = MathUtils.clamp(b, -Math.abs(this.aroundSpeed), Math.abs(this.aroundSpeed));
    }
    const [cos, sin] = [Math.cos(this.heading), Math.sin(this.heading)];
    this.forwardSpeed = this.aheadSpeed * cos + this.aroundSpeed * sin;
    this.leftSpeed = this.aroundSpeed * cos - this.aheadSpeed * sin;
    this.face(this.attitude);
  }

  // ------------------------------------------------------------ feeling the rock

  /** Smoothed distance to the rock from the middle of the body, and `felt`, the way it faces. */
  private gapHere = 0;

  private feel(): void {
    this.direction(this.forward);
    this.aside.crossVectors(this.normal, this.forward);
    let gap = 0;
    this.felt.set(0, 0, 0);
    for (const [side, front] of rock.feel) {
      this.spot.copy(this.centre).addScaledVector(this.aside, side).addScaledVector(this.forward, front);
      gap += this.rock.surface(this.spot, this.found, this.facing);
      this.felt.add(this.facing);
    }
    this.gapHere = gap / rock.feel.length;
    if (this.felt.lengthSq() < 1e-4) this.felt.copy(this.normal);
    this.felt.normalize();
  }

  /** How much further out the body must be for all of it to be clear. Negative by how much it could come in. */
  private tooClose(): number {
    this.direction(this.forward);
    let worst = -Infinity;
    for (const { forward, height, radius } of config.spheres) {
      this.spot.copy(this.centre).addScaledVector(this.normal, height - HEIGHT).addScaledVector(this.forward, forward);
      worst = Math.max(worst, radius - this.rock.surface(this.spot, this.found, this.facing));
    }
    return worst;
  }

  /** Keeps the directions along the rock square to it, with "up" as near to upwards as the rock allows. */
  private settleFrame(dt: number): void {
    const { ahead, normal } = this;
    ahead.addScaledVector(normal, -ahead.dot(normal)).normalize();
    // On the flat there is no up, so it keeps the way it was going.
    const steep = MathUtils.smoothstep(Math.hypot(normal.x, normal.z), 0.45, 0.8);
    if (steep > 0) {
      this.push.copy(UP).addScaledVector(normal, -normal.y).normalize();
      const angle = Math.atan2(this.aside.crossVectors(ahead, this.push).dot(normal), ahead.dot(this.push));
      ahead.applyAxisAngle(normal, angle * (dt >= 1 ? 1 : 1 - Math.exp(-7 * steep * dt)));
    }
    this.left.crossVectors(normal, ahead);
  }

  /** The way the body points. */
  private direction(out: Vector3): Vector3 {
    return out.copy(this.ahead).multiplyScalar(Math.cos(this.heading)).addScaledVector(this.left, Math.sin(this.heading));
  }

  private face(out: Quaternion): void {
    this.direction(this.forward);
    this.push.crossVectors(this.normal, this.forward);
    out.setFromRotationMatrix(this.basis.makeBasis(this.push, this.normal, this.forward));
  }

  /** Slides along the rock until the body is clear of trees, the ground and anything else. */
  private clearObstacles(): boolean {
    let touched = false;
    this.direction(this.forward);
    for (const { forward, height, radius } of config.spheres) {
      this.spot.copy(this.centre).addScaledVector(this.normal, height - HEIGHT).addScaledVector(this.forward, forward);
      const depth = this.physics.overlapOffRock(this.spot, radius, this.push);
      if (depth <= 0) continue;
      this.push.addScaledVector(this.normal, -this.push.dot(this.normal));
      const flat = this.push.length();
      if (flat < 0.05) continue;
      touched = true;
      this.centre.addScaledVector(this.push.divideScalar(flat), Math.min(depth / flat, 0.05));
    }
    return touched;
  }

  // ------------------------------------------------------------ turning over

  private maybeFlip(left: number, up: number, dt: number): boolean {
    const { hold, push, minHeight, back, seconds } = config.flip;
    this.downHeld = up < -push && Math.abs(left) < -up ? this.downHeld + dt : 0;
    const wanted = this.headFirst ? up > back && up > Math.abs(left) : this.downHeld >= hold;
    if (!wanted || this.normal.y > 0.6) return false;
    if (!this.headFirst && this.physics.floorBelow(this.centre.x, this.centre.y, this.centre.z, minHeight) !== null) return false;
    const side = [this.sideSign, -this.sideSign].find((way) => this.roomToSwing(way));
    if (side === undefined) return false;
    this.turned.centre.copy(this.centre);
    this.headFirst = !this.headFirst;
    this.lean = 0;
    this.face(this.turned.attitude);
    this.move = spin('flip', this.rock, seconds, this, this.turned, side, 0);
    this.phase = 'move';
    this.progress = 0;
    this.aheadSpeed = this.aroundSpeed = this.forwardSpeed = this.leftSpeed = 0;
    return true;
  }

  private roomToSwing(way: number): boolean {
    for (const { forward, height, radius } of config.spheres) {
      for (const angle of [0.8, 1.57, 2.35]) {
        this.spot.copy(this.centre).addScaledVector(this.normal, height - HEIGHT)
          .addScaledVector(this.ahead, forward * Math.cos(angle)).addScaledVector(this.left, forward * Math.sin(angle) * way * (this.headFirst ? -1 : 1));
        // Rock sticking out by less than a paw's reach is swung over.
        if (this.rock.surface(this.spot, this.found, this.facing) < radius * 0.35 || this.physics.overlapOffRock(this.spot, radius, this.push) > 0) return false;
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

  // ------------------------------------------------------------ leaving

  /** Stands up where there is room: going on ahead, or on a ledge when the stick is let go. */
  private maybeStand(left: number, up: number, dt: number): boolean {
    const { flat, pause, seconds } = rock.stand;
    const pushed = Math.hypot(left, up) > 0.2;
    this.letGoFor = pushed ? 0 : this.letGoFor + dt;
    if (this.normal.y < flat || (!pushed && this.letGoFor < pause)) return false;
    this.direction(this.forward).setY(0);
    const facing = Math.atan2(this.forward.x, this.forward.z);
    for (const turn of pushed ? [0] : [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5]) {
      const floor = this.roomToStand(facing + turn, pushed);
      if (floor === null) continue;
      this.end.copy(this.centre).setY(floor + HEIGHT);
      this.exitYaw = facing + turn;
      this.endAttitude.setFromAxisAngle(UP, this.exitYaw);
      this.phase = 'dismount';
      this.turn.copy(this.attitude);
      this.beginPath(this.start.copy(this.centre), this.velocity, this.turn, seconds, this.outward.copy(UP));
      return true;
    }
    return false;
  }

  /** Height of the ground if the creature could stand here facing this way. */
  private roomToStand(yaw: number, onwards: boolean): number | null {
    const { x, y, z } = this.centre;
    const floor = this.physics.floorBelow(x, y + 0.05, z, HEIGHT * 2);
    if (floor === null) return null;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    // On a narrow ledge with more rock ahead it goes on climbing.
    if (onwards && this.physics.castSphere(this.spot.set(x, floor + 0.36, z), this.push.set(sin, 0, cos), 0.1, rock.stand.ahead) !== null) return null;
    for (const far of onwards ? [-0.1, 0.18, 0.4] : [-0.15, 0.2]) {
      const there = this.physics.floorBelow(x + sin * far, floor + 0.4, z + cos * far, 0.8);
      if (there === null || Math.abs(there - floor) > rock.stand.level + Math.abs(far) * 0.35) return null;
    }
    for (const { forward, height, radius } of standing) {
      this.spot.set(x + sin * forward, floor + height + 0.02, z + cos * forward);
      if (this.physics.overlap(this.spot, radius, this.push) > 0.03 && this.push.y < 0.7) return null;
    }
    return floor;
  }

  /** Backing or coming down onto the ground, a ledge or the water. */
  private maybeStepOff(): RockExit | null {
    if (this.normal.y > 0.7) return null;
    const { height, seconds, distance } = this.headFirst ? config.stepOff.headFirst : config.stepOff;
    this.outward.copy(this.normal).setY(0).normalize();
    this.end.copy(this.centre).addScaledVector(this.normal, -HEIGHT).addScaledVector(this.outward, distance);
    const sole = this.end.y;
    const floor = this.physics.floorBelow(this.end.x, sole + 0.3, this.end.z, 1.5);
    if (floor === null || sole - floor > height) return null;
    // Not onto a slope it could not stand on.
    const beyond = this.physics.floorBelow(this.end.x + this.outward.x * 0.2, floor + 0.4, this.end.z + this.outward.z * 0.2, 0.8);
    if (beyond === null || Math.abs(beyond - floor) > 0.2) return null;
    this.end.y = floor + HEIGHT;
    this.phase = 'dismount';
    const facing = this.headFirst ? 1 : -1;
    this.exitYaw = Math.atan2(facing * this.outward.x, facing * this.outward.z);
    this.endAttitude.setFromAxisAngle(UP, this.exitYaw);
    this.turn.copy(this.attitude);
    this.beginPath(this.start.copy(this.centre), this.velocity, this.turn, seconds, this.outward);
    return null;
  }

  /** Lets go. `velocity` and `exitYaw` say how. */
  private release(exit: RockExit, { viewYaw, stickX, stickY }: ClimbIntent): void {
    this.letGo();
    if (exit === 'stand') {
      this.velocity.set(0, 0, 0);
      return;
    }
    const facing = this.headFirst ? 1 : -1;
    const out = this.point.copy(this.normal).setY(0);
    if (out.length() < 0.2) out.copy(this.ahead).setY(0).negate();
    out.normalize();
    if (exit === 'drop') {
      this.exitYaw = Math.atan2(facing * out.x, facing * out.z);
      this.velocity.set(out.x * config.drop.out, 0, out.z * config.drop.out);
      return;
    }
    const wish = this.push.set(
      Math.sin(viewYaw) * stickY - Math.cos(viewYaw) * stickX, 0, Math.cos(viewYaw) * stickY + Math.sin(viewYaw) * stickX);
    const away = wish.dot(out);
    if (away < 0.35) wish.addScaledVector(out, 0.35 - away);
    if (Math.hypot(stickX, stickY) < 0.3 || wish.length() < 0.4) wish.copy(out);
    wish.normalize();
    const side = wish.x * out.z - wish.z * out.x;
    if (Math.abs(side) < 0.2) wish.applyAxisAngle(UP, side >= 0 ? 0.2 : -0.2);
    this.exitYaw = Math.atan2(wish.x, wish.z);
    this.velocity.copy(wish).multiplyScalar(config.leap.out).setY(config.leap.up);
  }

  /** Lets go without pushing off, as into water. */
  drop(): void {
    this.letGo();
  }

  private letGo(): void {
    this.sinceReleased = 0;
    this.phase = 'off';
    this.limb = null;
    this.forwardSpeed = this.leftSpeed = 0;
  }

  // ------------------------------------------------------------ paths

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
    const gap = this.point.subVectors(centre, this.end).dot(outward);
    const closing = -velocity.dot(outward);
    this.settleTime = closing > 0.01 ? MathUtils.clamp((2.6 * gap) / closing, 0.08, seconds) : seconds;
  }

  /** The same curve as onto and off a trunk: leaves at the speed it arrived with and ends at rest. */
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
    this.attitude.slerpQuaternions(this.startAttitude, this.endAttitude, MathUtils.smoothstep(this.progress, 0, this.phase === 'grab' ? 0.65 : 0.85));
    if (this.progress >= 1) done();
  }
}

/** Share of the distance covered, and how much of the starting speed is still felt. */
function ease(t: number): [number, number] {
  return [t * t * (3 - 2 * t), t * (1 - t) * (1 - t)];
}
