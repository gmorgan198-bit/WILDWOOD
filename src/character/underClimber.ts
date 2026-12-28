import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../data/climbing';
import { underConfig as config } from '../data/under';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { type Limb, limbPoint } from '../world/limb';
import type { Junction, LimbIndex } from '../world/limbIndex';
import type { BranchIntent } from './branchWalker';
import { glide, type Pose, pose, spin, type TreeMove } from './treeMove';

export type UnderPhase = 'off' | 'hold' | 'move';
export type UnderExit = 'drop' | 'trunk' | 'top';

const UP = new Vector3(0, 1, 0);
const HEIGHT = climbingConfig.bodyHeight;
const LOOK_AHEAD = 0.6;

const [limbHere, limbUp, limbSide, limbNormal, limbForward, limbLeft] = [limbPoint(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const basis = new Matrix4();

/**
 * Where the body is, held to the bark at a distance along a branch. `round` is the angle
 * from straight below it, up either side, to half a turn on top.
 */
export function poseRound(limb: Limb, along: number, round: number, facing: number, out: Pose): void {
  const { centre, axis, radius } = limb.at(along, limbHere);
  limbUp.copy(UP).addScaledVector(axis, -axis.y).normalize();
  limbSide.crossVectors(limbUp, axis);
  limbNormal.copy(limbUp).multiplyScalar(-Math.cos(round)).addScaledVector(limbSide, Math.sin(round));
  limbForward.copy(axis).multiplyScalar(facing);
  limbLeft.crossVectors(limbNormal, limbForward);
  out.centre.copy(centre).addScaledVector(limbNormal, radius + HEIGHT);
  out.attitude.setFromRotationMatrix(basis.makeBasis(limbLeft, limbNormal, limbForward));
}

/** Round the branch from one side to another, belly to the bark all the way. */
export function swingRound(
  kind: 'swingUnder' | 'swingUp', limb: Limb, facing: number,
  from: { along: number; round: number }, to: { along: number; round: number },
): TreeMove {
  const seconds = config.swing.least + config.swing.half * (Math.abs(to.round - from.round) / Math.PI);
  return {
    kind, limb, seconds,
    at(t, out) {
      const s = MathUtils.smootherstep(t, 0, 1);
      poseRound(limb, MathUtils.lerp(from.along, to.along, s), MathUtils.lerp(from.round, to.round, s), facing, out);
    },
  };
}

/** 1 hanging straight down, 0 from half way up the side. Swinging under, it runs ahead, so the camera can too. */
export function howFarBelow(move: TreeMove | null, progress: number, attitude: Quaternion): number {
  if (move?.kind === 'swingUnder') return MathUtils.smoothstep(progress, 0, 0.4);
  return MathUtils.smoothstep(-limbUp.copy(UP).applyQuaternion(attitude).y, 0, 0.8);
}

/** Whether a planned move keeps the body out of every other limb. */
export function moveClear(limbs: LimbIndex, move: TreeMove, own: readonly Limb[]): boolean {
  const at = pose();
  const point = new Vector3();
  for (let t = 0.1; t <= 1.001; t += 0.1) {
    move.at(Math.min(t, 1), at);
    for (const { forward, height, radius } of climbingConfig.spheres) {
      point.set(0, height - HEIGHT, forward).applyQuaternion(at.attitude).add(at.centre);
      for (const limb of limbs.near(point)) {
        // Against the bark it is on, only the middle of the body matters.
        const least = own.includes(limb) ? 0.05 : radius - config.brush;
        if (limb.gap(point) < least) return false;
      }
    }
  }
  return true;
}

/** Hangs from the underside of a branch and climbs along it, or round it, upside down. */
export class UnderClimber {
  phase: UnderPhase = 'off';
  limb: Limb | null = null;
  readonly centre = new Vector3();
  readonly attitude = new Quaternion();
  readonly velocity = new Vector3();
  forwardSpeed = 0;
  /** Over the bark, to the body's own left. */
  leftSpeed = 0;
  progress = 0;
  move: TreeMove | null = null;
  junction: Junction | null = null;
  /** Pushing on from the trunk: the held stick still means onwards, though the camera faces the other way. */
  carried = false;

  along = 0;
  round = 0;
  facing: 1 | -1 = 1;
  private speed = 0;
  private roundSpeed = 0;
  private reaching = 0;
  private readonly forward = new Vector3();
  private readonly side = new Vector3();
  private readonly point = new Vector3();
  private readonly push = new Vector3();
  private readonly last = new Vector3();
  private readonly next = pose();

  /** @param getOnTop tries to pull up onto the branch. False if there is no clear way. */
  constructor(
    private readonly physics: PhysicsWorld, private readonly limbs: LimbIndex,
    private readonly getOnTop: (under: UnderClimber) => boolean,
  ) {}

  get active(): boolean {
    return this.phase !== 'off';
  }

  /** Direction it faces on the ground plane. */
  get yaw(): number {
    this.forward.set(0, 0, 1).applyQuaternion(this.attitude);
    return Math.atan2(this.forward.x, this.forward.z);
  }

  // ------------------------------------------------------------ getting on

  /** From the trunk just beneath the branch, reaching out along it. */
  fromTrunk(junction: Junction, from: Pose, velocity: Vector3): boolean {
    const { seconds, dip, tries } = config.reach;
    const start = pose();
    start.centre.copy(from.centre);
    start.attitude.copy(from.attitude);
    for (const further of tries) {
      const along = this.clamp(junction.branch, junction, junction.exit + config.fromTrunk.away + further, 1);
      poseRound(junction.branch, along, 0, 1, this.next);
      const move = glide('reachUnder', junction.branch, seconds, start, this.next,
        { velocity, bulge: this.push.copy(UP).multiplyScalar(-dip), turning: [0.05, 0.95] });
      if (!moveClear(this.limbs, move, [junction.trunk, junction.branch])) continue;
      this.enter(junction.branch, junction, along, 1, move);
      this.carried = true;
      return true;
    }
    return false;
  }

  /** From on top of the branch, over whichever side is clear. `side` is the one asked for, or 0. */
  fromTop(limb: Limb, junction: Junction | null, along: number, facing: 1 | -1, side: number): boolean {
    const under = this.clamp(limb, junction, along, facing);
    for (const way of side < 0 ? [-1, 1] : [1, -1]) {
      const move = swingRound('swingUnder', limb, facing, { along, round: way * Math.PI }, { along: under, round: 0 });
      if (!moveClear(this.limbs, move, [limb])) continue;
      this.enter(limb, junction, under, facing, move);
      return true;
    }
    return false;
  }

  private enter(limb: Limb, junction: Junction | null, along: number, facing: 1 | -1, move: TreeMove): void {
    this.limb = limb;
    this.junction = junction;
    this.along = along;
    this.facing = facing;
    this.round = this.speed = this.roundSpeed = this.forwardSpeed = this.leftSpeed = this.reaching = 0;
    this.carried = false;
    this.begin(move);
    move.at(0, this);
  }

  private begin(move: TreeMove): void {
    this.move = move;
    this.phase = 'move';
    this.progress = 0;
    this.speed = this.roundSpeed = this.forwardSpeed = this.leftSpeed = 0;
  }

  // ------------------------------------------------------------ each step

  step(intent: BranchIntent, dt: number): UnderExit | null {
    this.last.copy(this.centre);
    if (Math.hypot(intent.stickX, intent.stickY) < 0.3 || intent.stickY < Math.abs(intent.stickX)) this.carried = false;
    let exit: UnderExit | null = null;
    if (this.move) {
      this.progress = Math.min(this.progress + dt / this.move.seconds, 1);
      this.move.at(this.progress, this);
      if (this.progress >= 1) {
        this.phase = 'hold';
        this.move = null;
      }
    } else exit = this.climb(intent, dt);
    if (exit !== 'top') this.velocity.subVectors(this.centre, this.last).divideScalar(dt);
    if (exit === 'drop') this.velocity.multiplyScalar(0.5).y = -config.drop.down;
    if (exit) this.release();
    return exit;
  }

  private climb(intent: BranchIntent, dt: number): UnderExit | null {
    if (intent.actionPressed) return 'drop';
    if (intent.jumpPressed && this.getOnTop(this)) return 'top';
    const limb = this.limb as Limb;
    const { axis } = limb.at(this.along, limbHere);
    this.forward.copy(axis).setY(0).normalize().multiplyScalar(this.facing);
    // The side that `round` counts up towards.
    this.side.crossVectors(UP, axis).normalize();
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    let [ahead, across] = push > 0.15
      ? [(intent.x * this.forward.x + intent.z * this.forward.z) / push, (intent.x * this.side.x + intent.z * this.side.z) / push] : [0, 0];
    if (this.carried) [ahead, across] = [1, 0];

    const { share, speed } = config;
    const strength = intent.sprint && push > 0.3 ? 1 : push;
    let along = 0;
    if (ahead > share.along) along = strength * (intent.sprint && push > 0.3 ? speed.scramble : speed.climb);
    else if (ahead < -share.turn) {
      if (Math.abs(this.speed) < 0.15 && this.turnRound()) return null;
      along = -strength * speed.back;
    }
    const round = Math.abs(across) > share.round ? Math.sign(across) * push * config.round : 0;
    if (round !== 0 && Math.abs(this.round) > config.over && Math.sign(round) === Math.sign(this.round) && this.getOnTop(this)) return 'top';
    this.travel(along, round, dt);

    const wantsTrunk = this.facing < 0 && this.junction !== null && along > 0 && push > 0.5
      && this.along < this.end(limb, this.junction, -1, -1) + 0.06 && Math.abs(this.round) < 0.9;
    this.reaching = wantsTrunk ? this.reaching + dt : 0;
    return this.reaching > config.toTrunk.hold ? 'trunk' : null;
  }

  private travel(along: number, round: number, dt: number): void {
    const limb = this.limb as Limb;
    const { accelerate, stop, slowEarly, over } = config;
    const close = (now: number, want: number): number => {
      const { rate, max } = Math.abs(want) > Math.abs(now) ? accelerate : stop;
      if (want === 0 && Math.abs(now) < 0.03) return 0;
      return now + MathUtils.clamp((want - now) * rate, -max, max) * dt;
    };
    const wanted = close(this.speed, along);
    const limit = wanted === 0 ? 0 : Math.sqrt(2 * slowEarly * this.roomAhead(Math.sign(wanted)));
    this.speed = MathUtils.clamp(wanted, -limit, limit);
    this.roundSpeed = close(this.roundSpeed, round);

    const { radius } = limb.at(this.along, limbHere);
    const to = this.clamp(limb, this.junction, this.along + this.facing * this.speed * dt, this.facing);
    const turned = MathUtils.clamp(this.round + (this.roundSpeed / (radius + HEIGHT)) * dt, -over - 0.05, over + 0.05);
    const [oldAlong, oldRound] = [this.along, this.round];
    const deep = this.inTheWay(oldAlong, oldRound);
    // Something in the way stops only the part of the movement that runs into it.
    for (const [a, r] of [[to, turned], [to, oldRound], [oldAlong, turned], [oldAlong, oldRound]] as const) {
      this.along = a;
      this.round = r;
      if (this.inTheWay(a, r) <= Math.max(deep, 0.001)) break;
    }
    this.speed = ((this.along - oldAlong) * this.facing) / dt;
    const turning = (this.round - oldRound) / dt;
    this.roundSpeed = turning * (radius + HEIGHT);
    this.forwardSpeed = Math.abs(this.speed) < 0.005 ? 0 : this.speed;
    this.leftSpeed = Math.abs(turning) < 0.005 ? 0 : -turning * radius * this.facing;
    poseRound(limb, this.along, this.round, this.facing, this);
  }

  /** How deep the body would be in anything but its own branch. */
  private inTheWay(along: number, round: number): number {
    poseRound(this.limb as Limb, along, round, this.facing, this.next);
    let deepest = 0;
    for (const { forward, height, radius } of climbingConfig.spheres) {
      this.point.set(0, height - HEIGHT, forward).applyQuaternion(this.next.attitude).add(this.next.centre);
      deepest = Math.max(deepest, this.physics.overlapBeside(this.limb as Limb, this.point, radius, this.push));
    }
    return deepest;
  }

  private roomAhead(way: number): number {
    const limb = this.limb as Limb;
    const direction = this.facing * way;
    const end = Math.max((this.end(limb, this.junction, direction, this.facing) - this.along) * direction, 0);
    const front = climbingConfig.spheres[way > 0 ? 1 : 2];
    this.point.set(0, front.height - HEIGHT, front.forward).applyQuaternion(this.attitude).add(this.centre);
    this.push.set(0, 0, way).applyQuaternion(this.attitude);
    return Math.min(end, this.physics.roomBeside(limb, this.point, this.push, front.radius, LOOK_AHEAD));
  }

  /** Swings half way round under the branch, if there is room for the head and hips to sweep. */
  private turnRound(): boolean {
    const limb = this.limb as Limb;
    const facing = this.facing > 0 ? -1 : 1;
    const along = this.clamp(limb, this.junction, this.along, facing);
    poseRound(limb, along, this.round, facing, this.next);
    for (const side of [1, -1]) {
      const move = spin('flip', limb, config.turn, this, this.next, side, 0);
      if (!moveClear(this.limbs, move, [limb])) continue;
      this.along = along;
      this.facing = facing;
      this.begin(move);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ limits

  /** The furthest the middle of the body may go in a direction along the branch. */
  private end(limb: Limb, junction: Junction | null, direction: number, facing: number): number {
    const { fromTrunk, fromTip } = config;
    return direction > 0
      ? limb.climbEnd - (facing > 0 ? fromTip.away : fromTip.towards)
      : (junction?.exit ?? 0) + (facing > 0 ? fromTrunk.away : fromTrunk.towards);
  }

  private clamp(limb: Limb, junction: Junction | null, along: number, facing: number): number {
    return MathUtils.clamp(along, this.end(limb, junction, -1, facing), this.end(limb, junction, 1, facing));
  }

  private release(): void {
    this.phase = 'off';
    this.limb = null;
    this.move = null;
    this.carried = false;
    this.forwardSpeed = this.leftSpeed = 0;
  }
}
