import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { branchConfig as config } from '../data/branches';
import { climbingConfig } from '../data/climbing';
import { movementConfig } from '../data/movement';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { type Limb, type LimbPoint, limbPoint } from '../world/limb';
import type { Junction, LimbIndex } from '../world/limbIndex';
import type { ClimbIntent } from './climber';
import { glide, type Pose, pose, spin, type TreeMove } from './treeMove';
import { moveClear, swingRound } from './underClimber';

/** What the player wants on a branch: a direction in the world, as on the ground. */
export interface BranchIntent extends ClimbIntent {
  x: number;
  z: number;
  crouchPressed?: boolean;
}

export type BranchPhase = 'off' | 'hold' | 'windUp' | 'move';
export type BranchExit = 'leap' | 'drop' | 'trunk' | 'under';

const UP = new Vector3(0, 1, 0);
const HEIGHT = climbingConfig.bodyHeight;
const STEP = 0.1;

/**
 * Walks along the top of a branch. Its place is a distance along the branch, and the
 * body always stays on the upper side, so it can neither slip off nor sink in.
 */
export class BranchWalker {
  phase: BranchPhase = 'off';
  limb: Limb | null = null;
  readonly centre = new Vector3();
  readonly attitude = new Quaternion();
  readonly velocity = new Vector3();
  /** Out from the bark under the body. */
  readonly normal = new Vector3(0, 1, 0);
  /** Speed the way it faces. */
  forwardSpeed = 0;
  progress = 0;
  move: TreeMove | null = null;
  crouched = false;
  /** 1 on a branch thin enough to need balancing, 0 on a wide one. */
  narrow = 0;
  /** The trunk being reached for, after a `trunk` exit. */
  junction: Junction | null = null;

  private along = 0;
  /** 1 facing the tip, -1 facing the trunk. */
  private facing: 1 | -1 = 1;
  private moveAlong = 0;
  private moveFacing: 1 | -1 = 1;
  private moveSpeed = 0;
  private reaching = 0;
  private windUp = 1;
  /** The limb it was last on. */
  released: Limb | null = null;
  private sinceReleased = 9;
  private pause = 0;

  private readonly here: LimbPoint = limbPoint();
  private readonly target = pose();
  private readonly forward = new Vector3();
  private readonly left = new Vector3();
  private readonly point = new Vector3();
  private readonly push = new Vector3();
  private readonly last = new Vector3();
  private readonly basis = new Matrix4();

  /** @param getUnder tries to swing beneath the branch, to the side asked for. False if there is no clear way. */
  constructor(
    private readonly physics: PhysicsWorld, private readonly limbs: LimbIndex,
    private readonly getUnder: (limb: Limb, junction: Junction | null, along: number, facing: 1 | -1, side: number) => boolean = () => false,
  ) {}

  get active(): boolean {
    return this.phase !== 'off';
  }

  /** Direction it faces on the ground plane. */
  get yaw(): number {
    this.forward.set(0, 0, 1).applyQuaternion(this.attitude);
    return Math.atan2(this.forward.x, this.forward.z);
  }

  /** Close to the trunk and facing it, so it could climb on. */
  get atTrunk(): boolean {
    return this.phase === 'hold' && this.facing < 0 && this.junction !== null && this.along < this.nearEnd(-1) + 0.12;
  }

  tick(dt: number): void {
    this.sinceReleased += dt;
  }

  // ------------------------------------------------------------ getting on

  /** From the trunk, beside the branch or just above it. Does nothing if another branch is in the way. */
  mount(junction: Junction, from: Pose, velocity: Vector3, headFirst: boolean): boolean {
    const beside = this.push.copy(from.centre).sub(junction.top);
    beside.addScaledVector(junction.out, -beside.dot(junction.out)).setY(0);
    const down = from.centre.y - junction.top.y > config.mount.down.from && beside.length() < 0.36;
    // Backing down onto it leaves the head towards the trunk. Every other way faces out.
    const facing = down && !headFirst ? -1 : 1;
    this.enter(junction.branch);
    const seconds = down ? config.mount.stepDown : config.mount.pullUp;
    // Out to the side and over the top, never through the branch. Tighter ways are for
    // when another branch is close above.
    const outward = down ? junction.out : beside.clone().normalize();
    const ways = down ? [[0.05, 0.05]] as const : [[0.05, 0.12], [0.08, 0.04], [0.16, 0.02], [0.2, -0.06], [0.26, -0.12], [0.32, -0.04]] as const;
    for (const [aside, over] of ways) {
      const bulge = outward.clone().multiplyScalar(aside).addScaledVector(UP, over);
      this.begin(this.nearEnd(facing), facing, 0, (to) => {
        // Coming from the far side it goes round the trunk, not through it.
        const half = this.point.addVectors(from.centre, to.centre).multiplyScalar(0.5).add(bulge);
        const short = HEIGHT - junction.trunk.surface(half, this.forward, this.left);
        if (short > 0) bulge.addScaledVector(this.left, short);
        return glide(down ? 'stepDown' : 'pullUp', junction.branch, seconds, from, to, { velocity, bulge, turning: down ? [0, 0.9] : [0.04, 0.86] });
      });
      if (this.pathClear()) return true;
    }
    this.release('drop');
    this.sinceReleased = 9;
    return false;
  }

  /** From underneath, or part of the way round it, up onto the top. Does nothing if there is no clear way. */
  rise(limb: Limb, along: number, facing: 1 | -1, round: number, intentSide: number): boolean {
    this.enter(limb);
    const to = this.clearPlace(along, facing);
    const first = Math.abs(round) > 0.2 ? Math.sign(round) : intentSide < 0 ? -1 : 1;
    for (const way of [first, -first]) {
      const move = swingRound('swingUp', limb, facing, { along, round }, { along: to, round: way * Math.PI });
      if (!moveClear(this.limbs, move, [limb])) continue;
      this.begin(to, facing, 0, () => move);
      return true;
    }
    this.release('drop');
    this.sinceReleased = 9;
    return false;
  }

  /** Lands on a branch below, or just catches the edge of one, if there is one here. */
  land(from: Pose, velocity: Vector3): boolean {
    const { beside, below, seconds, scrabble, speedKept, sink } = config.land;
    if (velocity.y > 1) return false;
    for (const limb of this.limbs.near(from.centre)) {
      if (limb.data.kind !== 'branch' || (limb === this.released && this.sinceReleased < this.pause)) continue;
      const along = limb.nearest(this.point.copy(from.centre).addScaledVector(UP, -HEIGHT));
      const { centre, axis, radius } = limb.at(along, this.here);
      const above = from.centre.y - HEIGHT - centre.y - radius;
      this.point.subVectors(from.centre, centre).setY(0);
      this.forward.copy(axis).setY(0).normalize();
      const end = Math.abs(this.point.dot(this.forward));
      const side = this.point.addScaledVector(this.forward, -this.point.dot(this.forward)).length();
      if (above > 0.02 || above < -below || side > radius + beside || end > 0.12) continue;
      // Still going up and about to clear it: come down on it properly instead.
      if (velocity.y > 0 && above + velocity.y ** 2 / (2 * movementConfig.jump.riseGravity) > 0.01) continue;

      const beyond = this.point.clone().normalize();
      const way = velocity.dot(this.forward);
      const looking = this.point.set(0, 0, 1).applyQuaternion(from.attitude).dot(this.forward);
      const facing = (Math.abs(way) > 0.6 ? way : looking) >= 0 ? 1 : -1;
      this.enter(limb);
      const low = MathUtils.clamp((-above - 0.05) / below, 0, 1);
      const time = seconds + scrabble * Math.max(low, side / (radius + beside) - 0.4);
      const place = MathUtils.clamp(along + way * speedKept * time * 0.45 * (1 - low * 0.75), this.nearEnd(facing), this.tipEnd(facing));
      const speed = Math.min(Math.abs(way) * speedKept * (1 - low), this.safeSpeed(place, facing));
      const outward = beyond.clone();
      // From beside the branch it scrambles out and over; from above it sinks a little.
      const bulge = beyond.multiplyScalar(low * 0.1).setY(-0.02 + low * 0.08);
      const start = this.clearPlace(place, facing);
      // Coming in fast from the side would carry the body into the bark, so then it swings out wider.
      for (const wider of [0, 0.05, 0.1, 0.15, 0.2]) {
        this.begin(start, facing, speed, (to) => {
          const endVelocity = this.forward.set(0, 0, 1).applyQuaternion(to.attitude).multiplyScalar(speed);
          // Sinks onto its legs by a set depth, however fast it came down.
          const absorb = Math.min(time, (sink * 6.75) / Math.max(-velocity.y, 0.1));
          return glide('settle', limb, time, from, to, { velocity, absorb, endVelocity, bulge: bulge.clone().addScaledVector(outward, wider), turning: [0, 0.9] });
        });
        if (this.closest(limb) > config.land.clear) break;
      }
      return true;
    }
    return false;
  }

  /** Whether the planned move keeps the body out of every limb. */
  private pathClear(): boolean {
    const path = pose();
    for (let t = 0.15; t < 0.95; t += 0.1) {
      this.move?.at(t, path);
      for (const limb of this.limbs.near(path.centre)) {
        if (limb.gap(path.centre) < config.mount.clear) return false;
      }
    }
    return true;
  }

  /** Nearest the middle of the body comes to a limb during the planned move. */
  private closest(limb: Limb): number {
    const path = pose();
    let nearest = Infinity;
    for (let t = 0.05; t < 1; t += 0.05) {
      this.move?.at(t, path);
      nearest = Math.min(nearest, limb.gap(path.centre));
    }
    return nearest;
  }

  private enter(limb: Limb): void {
    this.limb = limb;
    this.junction = this.limbs.junctions.find(({ branch }) => branch === limb) ?? null;
    this.crouched = false;
    this.reaching = 0;
    this.narrow = 0;
    this.forwardSpeed = 0;
  }

  /** Starts a planned move to a place on the branch. */
  private begin(along: number, facing: 1 | -1, speed: number, plan: (to: Pose) => TreeMove): void {
    this.poseAt(along, facing, this.target);
    this.move = plan(this.target);
    this.moveAlong = along;
    this.moveFacing = facing;
    this.moveSpeed = speed;
    this.phase = 'move';
    this.progress = 0;
    this.move.at(0, this);
  }

  // ------------------------------------------------------------ each step

  step(intent: BranchIntent, dt: number): BranchExit | null {
    this.last.copy(this.centre);
    let exit: BranchExit | null = null;
    if (this.phase === 'move') exit = this.followMove(dt);
    else if (this.phase === 'windUp') {
      this.progress = Math.min(this.progress + dt / this.windUp, 1);
      this.advance(this.forwardSpeed, dt);
      if (this.progress >= 1) exit = 'leap';
    } else exit = this.walk(intent, dt);
    this.narrow = MathUtils.damp(this.narrow, this.narrowness(), 7, dt);
    this.velocity.subVectors(this.centre, this.last).divideScalar(dt);
    if (exit === 'drop') this.velocity.copy(this.dropVelocity);
    if (exit) this.release(exit);
    return exit;
  }

  private followMove(dt: number): BranchExit | null {
    const move = this.move as TreeMove;
    this.progress = Math.min(this.progress + dt / move.seconds, 1);
    move.at(this.progress, this);
    if (this.progress < 1) return null;
    this.move = null;
    this.phase = 'hold';
    if (move.kind === 'dropOff') return 'drop';
    this.along = this.moveAlong;
    this.facing = this.moveFacing;
    this.forwardSpeed = this.moveSpeed;
    return null;
  }

  private walk(intent: BranchIntent, dt: number): BranchExit | null {
    if (intent.crouchPressed) this.crouched = !this.crouched;
    if (intent.actionPressed) {
      if (this.atTrunk) return 'trunk';
      if (this.crouched) {
        this.forward.copy((this.limb as Limb).at(this.along, this.here).axis);
        const side = this.left.crossVectors(UP, this.forward).normalize().dot(this.push.set(intent.x, 0, intent.z));
        if (this.getUnder(this.limb as Limb, this.junction, this.along, this.facing, Math.abs(side) > 0.3 ? side : 0)) return 'under';
      }
      this.dropOff(intent);
      return null;
    }
    if (intent.jumpPressed) {
      const { still, running } = config.jump.windUp;
      this.windUp = MathUtils.lerp(still, running, Math.min(this.forwardSpeed / config.speed.run, 1));
      this.phase = 'windUp';
      this.progress = 0;
      return null;
    }
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    this.forward.set(0, 0, 1).applyQuaternion(this.attitude).setY(0).normalize();
    const share = push > 0.05 ? (intent.x * this.forward.x + intent.z * this.forward.z) / push : 0;
    let target = 0;
    if (push > 0.15 && share > config.along.walk) target = this.targetSpeed(push, intent.sprint);
    if (push > 0.15 && share < -config.along.turn && this.forwardSpeed <= config.turn.below) {
      this.turnRound();
      return null;
    }
    this.advance(target, dt);

    const wantsTrunk = this.atTrunk && target > 0 && push > 0.5;
    this.reaching = wantsTrunk ? this.reaching + dt : 0;
    return this.reaching > config.toTrunk.hold ? 'trunk' : null;
  }

  private targetSpeed(push: number, sprint: boolean): number {
    const { walk, jog, run, crawl, crawlFast } = config.speed;
    const { jogThreshold } = movementConfig;
    if (this.crouched) return sprint ? crawlFast : crawl * Math.max(0.5, push);
    if (sprint && push > 0.3) return run;
    if (push < jogThreshold) return walk * Math.max(0.35, push / jogThreshold);
    return MathUtils.lerp(walk, jog, Math.min((push - jogThreshold) / (0.95 - jogThreshold), 1));
  }

  /** Speeds up or slows towards a target, minding what is ahead, and moves. */
  private advance(target: number, dt: number): void {
    const { accelerate, brake } = config;
    const limit = this.safeSpeed(this.along, this.facing);
    const wanted = Math.min(target, limit);
    const { rate, max } = wanted > this.forwardSpeed ? accelerate : brake;
    let speed = this.forwardSpeed + MathUtils.clamp((wanted - this.forwardSpeed) * rate, -max, max) * dt;
    // Only a hard stop at an end may brake faster than that.
    speed = Math.min(speed, Math.max(limit, this.forwardSpeed - max * 1.5 * dt));
    if (wanted === 0 && speed < 0.05) speed = 0;
    const end = this.farEnd(this.facing);
    const [low, high] = this.facing > 0 ? [Math.min(this.along, end), end] : [end, Math.max(this.along, end)];
    const next = MathUtils.clamp(this.along + this.facing * speed * dt, low, high);
    this.forwardSpeed = speed < 0.02 && target === 0 ? 0 : Math.abs(next - this.along) / dt;
    this.along = next;
    this.poseAt(this.along, this.facing, this);
  }

  // ------------------------------------------------------------ limits

  /** Where the middle of the body may be, nearest the trunk and nearest the tip. */
  private nearEnd(facing: number): number {
    const { away, towards } = config.fromTrunk;
    return (this.junction?.exit ?? 0) + (facing > 0 ? away : towards);
  }

  private tipEnd(facing: number): number {
    const { away, towards } = config.fromTip;
    return (this.limb as Limb).climbEnd - (facing > 0 ? away : towards);
  }

  /** The end it is facing. */
  private farEnd(facing: number): number {
    return facing > 0 ? this.tipEnd(facing) : this.nearEnd(facing);
  }

  private clampPlace(along: number, facing: number): number {
    return MathUtils.clamp(along, this.nearEnd(facing), this.tipEnd(facing));
  }

  private bySize(radius: number): number {
    const table = config.safeSpeed;
    let [r0, v0]: readonly [number, number] = table[0];
    for (const [r1, v1] of table) {
      if (radius <= r1) return r1 === r0 ? v1 : MathUtils.mapLinear(Math.max(radius, r0), r0, r1, v0, v1);
      [r0, v0] = [r1, v1];
    }
    return v0;
  }

  /** Fastest it may go here and still slow in time for thinner bark, an end or a branch in the way. */
  private safeSpeed(along: number, facing: number): number {
    const limb = this.limb as Limb;
    const slowing = 2 * config.slowEarly;
    let safe = this.bySize(limb.at(along, this.here).radius);
    for (let ahead = STEP; ahead <= config.look; ahead += STEP) {
      const there = this.bySize(limb.at(along + facing * ahead, this.here).radius);
      safe = Math.min(safe, Math.sqrt(there * there + slowing * ahead));
    }
    const room = Math.min(Math.max((this.farEnd(facing) - along) * facing, 0), this.roomAhead(along, facing));
    // Closes the last few centimetres at a walk rather than creeping.
    return Math.min(safe, Math.sqrt(slowing * room), room * 60);
  }

  private roomAhead(along: number, facing: number): number {
    const { forward, height, radius } = config.front;
    const limb = this.limb as Limb;
    this.frame(along);
    this.point.copy(this.here.centre).addScaledVector(this.normal, this.here.radius + height).addScaledVector(this.left.copy(this.here.axis).multiplyScalar(facing), forward);
    // Already touching: only what lies ahead matters.
    if (this.physics.overlapBeside(limb, this.point, radius, this.push) > 0 && this.push.dot(this.left) > -0.2) return config.look;
    return this.physics.roomBeside(limb, this.point, this.left, radius, config.look);
  }

  /** The nearest place to stand where no other limb is in the way. */
  private clearPlace(along: number, facing: number): number {
    const { height, radius } = config.front;
    for (let away = 0; away < 0.7; away += 0.05) {
      for (const way of [1, -1]) {
        const place = this.clampPlace(along + away * way, facing);
        this.frame(place);
        this.point.copy(this.here.centre).addScaledVector(this.normal, this.here.radius + height);
        if ([-0.15, 0.05, 0.3].every((ahead) => this.physics.overlapBeside(
          this.limb as Limb, this.left.copy(this.point).addScaledVector(this.here.axis, facing * ahead), radius, this.push) === 0)) return place;
      }
    }
    return this.clampPlace(along, facing);
  }

  private narrowness(): number {
    if (!this.limb) return 0;
    const [thin, wide] = config.narrow;
    const along = this.phase === 'move' ? this.moveAlong : this.along;
    return 1 - MathUtils.smoothstep(this.limb.at(along, this.here).radius, thin, wide);
  }

  // ------------------------------------------------------------ poses

  private frame(along: number): void {
    const { axis } = (this.limb as Limb).at(along, this.here);
    this.normal.copy(UP).addScaledVector(axis, -axis.y).normalize();
  }

  private poseAt(along: number, facing: number, out: Pose): void {
    this.frame(along);
    out.centre.copy(this.here.centre).addScaledVector(this.normal, this.here.radius + HEIGHT);
    this.forward.copy(this.here.axis).multiplyScalar(facing);
    this.left.crossVectors(this.normal, this.forward);
    out.attitude.setFromRotationMatrix(this.basis.makeBasis(this.left, this.normal, this.forward));
  }

  private turnRound(): void {
    const facing = this.facing > 0 ? -1 : 1;
    // It pivots on the hind paws, so the middle ends up on their other side.
    const along = this.clampPlace(this.along - 2 * config.hindPaws * this.facing, facing);
    const side = this.openSide();
    const seconds = this.crouched ? config.turn.crouched : config.turn.seconds;
    this.forwardSpeed = 0;
    this.begin(along, facing, 0, (to) => spin('turn', this.limb as Limb, seconds, this, to, side, config.hindPaws));
  }

  /** 1 for its own left, -1 for its right: whichever has more room for the head to swing. */
  private openSide(): 1 | -1 {
    this.frame(this.along);
    this.left.set(1, 0, 0).applyQuaternion(this.attitude);
    const room = (way: number): number =>
      this.physics.roomBeside(this.limb as Limb, this.centre, this.push.copy(this.left).multiplyScalar(way), 0.1, 0.6);
    return room(1) >= room(-1) ? 1 : -1;
  }

  // ------------------------------------------------------------ leaving

  private readonly dropVelocity = new Vector3();

  /** Slips down over the side, letting go once clear of the bark. */
  private dropOff(intent: BranchIntent): void {
    const { seconds, out, down } = config.drop;
    const open = this.openSide();
    const wish = intent.x * this.left.x + intent.z * this.left.z;
    const side = Math.abs(wish) > 0.3 ? Math.sign(wish) : open;
    const limb = this.limb as Limb;
    this.dropVelocity.copy(this.left).multiplyScalar(side * out).setY(-down);
    this.forward.set(0, 0, 1).applyQuaternion(this.attitude);
    const yaw = Math.atan2(this.forward.x, this.forward.z);
    const sideways = this.left.clone().multiplyScalar(side);
    const { radius } = limb.at(this.along, this.here);
    this.begin(this.along, this.facing, 0, (to) => {
      to.centre.copy(this.here.centre).addScaledVector(sideways, radius + 0.27).addScaledVector(UP, 0.12);
      to.attitude.setFromAxisAngle(UP, yaw);
      return glide('dropOff', limb, seconds, this, to, {
        velocity: this.velocity, endVelocity: this.dropVelocity, bulge: sideways.clone().multiplyScalar(0.05).addScaledVector(UP, 0.03),
      });
    });
  }

  private release(exit: BranchExit): void {
    this.released = this.limb;
    this.pause = exit === 'drop' ? config.pause.drop : config.pause.leap;
    this.sinceReleased = 0;
    this.phase = 'off';
    this.move = null;
    this.crouched = false;
    if (exit !== 'trunk') this.limb = null;
  }
}
