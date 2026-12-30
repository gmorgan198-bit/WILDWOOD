import { MathUtils, Quaternion, Vector3 } from 'three';
import { branchConfig } from '../data/branches';
import { climbingConfig } from '../data/climbing';
import { underConfig } from '../data/under';
import { glidingConfig } from '../data/gliding';
import { movementConfig as config } from '../data/movement';
import { swimmingConfig } from '../data/swimming';
import { swingingConfig } from '../data/swinging';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { LimbIndex } from '../world/limbIndex';
import { groundHeight } from '../world/layout';
import type { River } from '../world/river';
import type { Vine } from '../world/vine';
import { BodyCollider } from './bodyCollider';
import { aimAtBranch } from './branchAim';
import { type BranchExit, type BranchIntent, BranchWalker } from './branchWalker';
import { Climber, type ClimbExit } from './climber';
import { Glider } from './glider';
import { type GroundReading, GroundSensor } from './groundSensor';
import { type MovementState, nextState } from './movementState';
import { RockClimber } from './rockClimber';
import { Swimmer } from './swimmer';
import { Swinger } from './swinger';
import type { TreeMoveKind } from './treeMove';
import { UnderClimber } from './underClimber';

/** What the player wants, already turned into world directions. */
export interface MoveIntent extends BranchIntent {
  jumpHeld: boolean;
  /** Folds the membranes in a glide. */
  foldPressed?: boolean;
  /** The Crouch and action buttons held down: dive, and up or down a vine. */
  crouchHeld?: boolean;
  actionHeld?: boolean;
}

const UP = new Vector3(0, 1, 0);

const negate = (q: Quaternion): Quaternion => q.set(-q.x, -q.y, -q.z, -q.w);

/** Past half a turn the short way round is the other way, which would show as a snap. */
function slerpLongWay(out: Quaternion, from: Quaternion, to: Quaternion, dot: number, t: number): void {
  const angle = Math.acos(MathUtils.clamp(dot, -0.999, 1));
  const a = Math.sin((1 - t) * angle);
  const b = Math.sin(t * angle);
  out.set(from.x * a + to.x * b, from.y * a + to.y * b, from.z * a + to.z * b, from.w * a + to.w * b).normalize();
}
const { bodyHeight } = climbingConfig;

const MOVE_STATE: Record<TreeMoveKind, MovementState> = {
  flip: 'turn', turn: 'turn', pullUp: 'pullUp', stepDown: 'pullUp', settle: 'land', dropOff: 'dismount',
  reachUnder: 'pullUp', swingUnder: 'pullUp', swingUp: 'pullUp',
};

/** Radius of the look ahead before the membranes open. */
const CLEAR = 0.16;
const LAUNCH_SPEED = Math.sqrt(2 * config.jump.riseGravity * config.jump.height);

/** Character physics at a fixed step. Knows nothing about input devices or models. */
export class CharacterMovement {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly groundNormal = new Vector3(0, 1, 0);
  yaw = 0;
  yawRate = 0;
  grounded = false;
  state: MovementState = 'fall';
  /** Downward speed at the last touchdown, and how many there have been. */
  landingImpact = 0;
  landings = 0;
  /** Which way the body is turned in space. Upright except on or just off a tree. */
  readonly attitude = new Quaternion();
  /** Where the soles rest: the ground below, or the bark. Equals `position` when upright. */
  readonly root = new Vector3();
  readonly climber: Climber;
  readonly rock: RockClimber;
  readonly branch: BranchWalker;
  readonly under: UnderClimber;
  readonly glider: Glider;
  readonly swinger: Swinger;
  readonly swimmer: Swimmer;
  /** Water over the soles when standing in it, and speed downwards on last breaking the surface. */
  wading = 0;
  splashSpeed = 0;
  splashes = 0;
  /** True when the Climb button would do something. */
  canClimb = false;
  /** True in the air when the Jump button would open the membranes. */
  canGlide = false;

  private readonly sensor: GroundSensor;
  private readonly body: BodyCollider;
  private readonly spawn = new Vector3();
  private sinceGrounded = 0;
  private sinceLanding = 1;
  private sinceJumpPressed = 1;
  private crouchTime = -1;
  private anticipation = 1;
  private airTime = 0;
  private leaping = false;
  /** Set while a helped jump is on its way to a branch. */
  private aimed = false;
  private jumpCut = false;
  /** 0 at an ordinary sprint, 1 flat out. Kept through a jump. */
  private charge = 0;
  /** The same from there to his top speed. */
  private bolt = 0;
  /** A leap off a tree always goes its full height, however short the tap. */
  private fullLeap = false;
  /** Turning upright again after leaving a tree. */
  private readonly leftAttitude = new Quaternion();
  private readonly upright = new Quaternion();
  private righting = 1;
  private rightingTime = 1;
  /** Where it was righting to last step, so turning far in the air can't flip it over. */
  private readonly rightingTo = new Quaternion();
  /** Only off a branch: a leap off a trunk is approved as it is, and can still flip there. */
  private offBranch = false;
  private readonly centre = new Vector3();
  private readonly path = new Vector3();
  /** Folded by hand, or by hitting something. Counts down after a crash. */
  private folded = false;
  private crashed = 0;
  /** Fresh off a vine it opens sooner, on the way up. */
  private offVine = false;

  constructor(
    private readonly physics: PhysicsWorld, spawn: Vector3,
    private readonly limbs = new LimbIndex([]), private readonly vines: readonly Vine[] = [],
    private readonly river: River | null = null,
  ) {
    this.under = new UnderClimber(physics, limbs, ({ limb, along, facing, round }) =>
      limb !== null && this.branch.rise(limb, along, facing, round, 0));
    this.branch = new BranchWalker(physics, limbs, (...place) => this.under.fromTop(...place));
    this.climber = new Climber(physics, limbs, (junction, climber) =>
      this.branch.mount(junction, climber, climber.velocity, climber.headFirst),
    (junction, climber) => this.under.fromTrunk(junction, climber, climber.velocity));
    this.rock = new RockClimber(physics);
    this.sensor = new GroundSensor(physics);
    this.body = new BodyCollider(physics);
    this.glider = new Glider(physics, limbs);
    this.swinger = new Swinger(vines, this.body);
    this.swimmer = new Swimmer(physics, this.body, river);
    this.spawn.copy(spawn);
    this.position.copy(spawn);
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Held by a trunk, a branch or rock, or hanging under a branch. */
  get onTree(): boolean {
    return this.climber.active || this.branch.active || this.rock.active || this.under.active;
  }

  /** 0..1 through the push before take-off. */
  get launchProgress(): number {
    if (this.climber.phase === 'windUp') return this.climber.progress;
    if (this.branch.phase === 'windUp') return this.branch.progress;
    if (this.rock.phase === 'windUp') return this.rock.progress;
    return this.crouchTime < 0 ? 0 : Math.min(this.crouchTime / this.anticipation, 1);
  }

  /** 0 at take-off, 1 at touchdown, judged from the ground coming up below. */
  airProgress = 0;
  /** Expected seconds until touchdown. */
  landingIn = 0;

  /** Radians, positive when the ground rises ahead. */
  get slopeAhead(): number {
    return Math.atan(this.riseAlong(Math.sin(this.yaw), Math.cos(this.yaw)));
  }

  /** Stands somewhere else, at rest. Only when nothing holds it: see `free`. */
  moveTo(x: number, y: number, z: number, yaw: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.yawRate = this.charge = this.bolt = 0;
    this.attitude.setFromAxisAngle(UP, yaw);
    this.root.copy(this.position);
  }

  /** Standing on the ground, or on something solid that is not a tree. */
  get free(): boolean {
    return this.grounded && !this.onTree && !this.swinger.active && !this.swimmer.active && !this.glider.active;
  }

  step(intent: MoveIntent, dt: number): void {
    this.updateTimers(intent, dt);
    this.climber.tick(dt);
    this.branch.tick(dt);
    this.rock.tick(dt);
    this.glider.tick(dt);
    this.swinger.tick(dt);
    this.river?.step(dt);
    if (!this.onTree && !this.swinger.active && !this.swimmer.active) {
      this.tryClimb(intent);
      if (!this.onTree) this.tryVine(intent, dt);
      if (!this.onTree && !this.swinger.active) this.tryWater();
    }
    if (this.swimmer.active) this.tryRockFromWater(intent);
    if (this.climber.active) this.stepClimb(intent, dt);
    else if (this.rock.active) this.stepRock(intent, dt);
    else if (this.branch.active) this.stepBranch(intent, dt);
    else if (this.under.active) this.stepUnder(intent, dt);
    else if (this.swinger.active) this.stepSwing(intent, dt);
    else if (this.swimmer.active) this.stepSwim(intent, dt);
    else this.stepUpright(intent, dt);
    for (const vine of this.vines) vine.step(dt);
  }

  // ------------------------------------------------------------ water

  /** Wades in, or starts to swim once it is deep enough to float. */
  private tryWater(): void {
    if (!this.river) return;
    const { position, swimmer, centre } = this;
    const water = swimmer.read(position.x, position.y + 0.1, position.z);
    const deep = water ? water.surface - position.y : 0;
    const wasDry = this.wading <= 0;
    this.wading = Math.max(deep, 0);
    if (!water || deep <= 0) return;
    if (wasDry) {
      this.splashSpeed = this.grounded ? Math.min(this.horizontalSpeed * 0.25, 1.2) : Math.max(-this.velocity.y, 0);
      this.splashes++;
    }
    // In the air it goes on falling until its body is in, in case there is a bottom to land on.
    if (deep < (this.grounded ? swimmingConfig.enter : bodyHeight)) return;
    const floor = this.physics.floorBelow(position.x, position.y + 0.3, position.z, 1);
    if (!this.grounded && floor !== null && water.surface - floor < swimmingConfig.enter) return;
    centre.copy(position).addScaledVector(UP, bodyHeight);
    swimmer.enter(centre, this.velocity, this.attitude, this.yaw);
    this.holdTree();
    this.leaping = false;
    this.righting = 1;
  }

  private stepSwim(intent: MoveIntent, dt: number): void {
    const { swimmer } = this;
    const exit = swimmer.step({
      x: intent.x, z: intent.z, sprint: intent.sprint,
      jumpPressed: intent.jumpPressed, upHeld: intent.jumpHeld, downHeld: intent.crouchHeld === true,
    }, dt);
    this.attitude.copy(swimmer.attitude);
    this.position.copy(swimmer.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(swimmer.velocity);
    this.yaw = swimmer.yaw;
    this.yawRate = swimmer.yawRate;
    this.wading = Math.max(swimmer.surface - this.position.y, 0);
    this.stayInWorld();
    if (!exit) {
      swimmer.centre.copy(this.position).addScaledVector(UP, bodyHeight);
      this.state = swimmer.under > 0.5 ? 'swim' : swimmer.effort > 0.12 ? 'paddle' : 'float';
      this.placeRoot();
      return;
    }
    this.startFall(0.3);
    if (exit === 'leap') {
      this.leaping = true;
      this.wading = 0;
      this.state = 'rise';
    } else if (exit === 'stand') {
      this.velocity.y = Math.min(this.velocity.y, 0);
      this.state = 'fall';
    } else this.wading = 0;
    this.stepUpright({ ...intent, jumpPressed: false }, dt);
  }

  // ------------------------------------------------------------ vines and gliding

  private tryVine(intent: MoveIntent, dt: number): void {
    const { swinger, centre } = this;
    // A dive or a helped jump to a branch goes past them.
    if (this.grounded || this.vines.length === 0 || this.aimed || intent.crouchHeld) {
      swinger.forget();
      return;
    }
    centre.copy(this.position).addScaledVector(UP, bodyHeight);
    if (!swinger.look(centre, this.velocity, this.attitude, this.yaw, intent.x, intent.z)) {
      if (!this.glider.active) swinger.steer(centre, this.velocity, dt);
      return;
    }
    this.glider.stop();
    this.holdTree();
    this.leaping = false;
  }

  private stepSwing(intent: MoveIntent, dt: number): void {
    const { swinger } = this;
    const facing = this.yaw;
    const letGo = swinger.step({
      x: intent.x, z: intent.z, jumpPressed: intent.jumpPressed,
      upHeld: intent.actionHeld === true, downHeld: intent.crouchHeld === true,
    }, dt);
    this.attitude.copy(swinger.attitude);
    this.position.copy(swinger.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(swinger.velocity);
    this.yaw = wrap(swinger.facing);
    this.yawRate = angleBetween(facing, this.yaw) / dt;
    this.state = 'swing';
    if (letGo) {
      // Leaves with exactly the speed it had.
      this.startFall(swingingConfig.release);
      this.offVine = true;
      this.leaping = true;
      this.stepUpright({ ...intent, jumpPressed: false }, dt);
      return;
    }
    this.placeRoot();
  }

  /** Off something and into the air, turning level from however it was held. */
  private startFall(seconds: number): void {
    this.offBranch = true;
    this.leftAttitude.copy(this.attitude);
    this.righting = 0;
    this.rightingTime = seconds;
    this.airTime = 0;
    this.sinceJumpPressed = 1;
    this.jumpCut = false;
    this.fullLeap = true;
    this.folded = false;
  }

  /** Opens and folds the membranes. */
  private chooseGlide(intent: MoveIntent, dt: number): void {
    const { glider } = this;
    const { open, land } = glidingConfig;
    this.crashed = Math.max(0, this.crashed - dt);
    this.canGlide = false;
    if (this.grounded) {
      this.folded = this.offVine = false;
      if (glider.active) glider.stop();
      return;
    }
    if (glider.active) {
      const touching = glider.contactIn < land.fold && this.landingIn < 0.2;
      if (!intent.foldPressed && !intent.jumpPressed && !touching && this.crashed === 0) return;
      glider.stop();
      this.startFall(0.25);
      // Folded by hand it stays folded, until opened by hand. Otherwise it may open again by itself.
      this.folded = intent.foldPressed === true;
      this.airProgress = 0;
      return;
    }
    if (this.crashed > 0 || this.aimed) return;
    const { x, y, z } = this.position;
    const height = y - (this.physics.floorBelow(x, y + 0.3, z, 12) ?? -Infinity);
    this.canGlide = this.airTime > 0.15 && height > open.byHand;
    const byHand = intent.jumpPressed && this.canGlide;
    const going = Math.hypot(intent.x, intent.z) > open.push || this.horizontalSpeed > open.speed;
    const ready = !this.folded && going && height > open.height && this.landingIn > open.landingIn
      && this.velocity.y < (this.offVine ? 4 : open.rising) && (this.offBranch || this.righting >= 0.6)
      && this.swinger.arrivesIn > swingingConfig.soon && this.clearAhead(open.landingIn) && !this.overWater(open.plunge);
    if (!byHand && !ready) return;
    this.sinceJumpPressed = 1;
    this.folded = this.offVine = false;
    this.righting = 1;
    glider.start(this.attitude);
  }

  /** Whether the jump it is on comes down in deep water, no further below than this. */
  private overWater(within: number): boolean {
    if (!this.river) return false;
    const { position, velocity, landingIn } = this;
    const [x, z] = [position.x + velocity.x * landingIn, position.z + velocity.z * landingIn];
    const floor = this.physics.floorBelow(x, position.y, z, 30);
    const water = floor === null ? null : this.swimmer.read(x, floor + 0.1, z);
    return water !== null && floor !== null && water.surface - floor > swimmingConfig.enter * 2 && position.y - water.surface < within;
  }

  /** Whether the jump it is on meets nothing for this long, so there is time to open. */
  private clearAhead(time: number): boolean {
    const { centre, path, velocity } = this;
    centre.copy(this.position).addScaledVector(UP, bodyHeight);
    path.copy(velocity).multiplyScalar(time);
    path.y -= config.jump.fallGravity * time * time * 0.5;
    const distance = path.length();
    return distance < 0.01 || this.physics.castSphere(centre, path.divideScalar(distance), CLEAR, distance) === null;
  }

  private glide(intent: MoveIntent, dt: number): void {
    const { glider, swinger, velocity } = this;
    this.centre.copy(this.position).addScaledVector(UP, bodyHeight);
    const heavy = velocity.y > 0 ? config.jump.riseGravity : config.jump.fallGravity;
    this.yaw = glider.fly(this.centre, velocity, this.yaw,
      { x: intent.x, z: intent.z, diveHeld: intent.crouchHeld === true }, heavy, swinger.coming ? swinger.target : null, dt);
    this.yawRate = approach(this.yawRate, glider.yawRate, 30 * dt);
    this.attitude.copy(glider.attitude);
  }

  private stepUpright(intent: MoveIntent, dt: number): void {
    if (this.grounded) this.steerOnGround(intent, dt);
    else if (!this.glider.active) this.steerInAir(intent, dt);
    if (!this.glider.active) this.updateJump(intent, dt);
    this.chooseGlide(intent, dt);
    if (this.glider.active) this.glide(intent, dt);
    else if (!this.grounded) this.applyGravity(intent, dt);
    const speed = this.velocity.length();
    this.move(dt);
    if (this.glider.active && speed - this.velocity.length() > glidingConfig.crash.speed) this.crashed = glidingConfig.crash.pause;
    if (this.branch.active) {
      this.glider.stop();
      this.state = 'land';
      this.placeRoot();
      return;
    }
    this.predictLanding(dt);
    this.stayInWorld();
    this.state = nextState(this.state, {
      grounded: this.grounded,
      crouching: this.crouchTime >= 0,
      horizontalSpeed: this.horizontalSpeed,
      verticalSpeed: this.velocity.y,
      timeSinceLanding: this.sinceLanding,
    });
    if (this.glider.active && !this.grounded) {
      this.state = this.glider.landing > 0.5 ? 'flare' : this.glider.dive > 0.5 ? 'dive' : 'glide';
      this.placeRoot();
      return;
    }
    this.rightBody(dt);
  }

  private tryClimb(intent: MoveIntent): void {
    const { climber, centre } = this;
    centre.copy(this.position).addScaledVector(UP, bodyHeight);
    if (this.grounded) {
      const limb = climber.offer(centre, this.yaw);
      this.canClimb = limb !== null;
      if (!limb) {
        const pressed = intent.actionPressed;
        this.canClimb = this.river !== null && this.crouchTime < 0 && this.rock.offer(centre, this.yaw, this.velocity, this.attitude, pressed);
        if (!this.canClimb || !pressed) return;
      } else if (!intent.actionPressed) return;
      else climber.climbOn(limb, centre, this.velocity, this.attitude);
    } else {
      this.canClimb = false;
      // A helped jump is going past the trunks to its branch, and a dive past rock.
      if (this.aimed || !(climber.catchInAir(centre, this.velocity, this.attitude, intent.x, intent.z)
        || this.river && !intent.crouchHeld && this.rock.catchInAir(centre, this.velocity, this.attitude, intent.x, intent.z))) return;
    }
    this.holdTree();
  }

  /** Out of the water and up the rock beside it. */
  private tryRockFromWater(intent: MoveIntent): void {
    const { swimmer, rock } = this;
    this.canClimb = swimmer.under < 0.5 && rock.offerFromWater(swimmer.centre, this.yaw, swimmer.velocity, swimmer.attitude, intent.actionPressed);
    if (!rock.active) return;
    swimmer.leave();
    this.wading = 0;
    this.holdTree();
  }

  private stepRock(intent: MoveIntent, dt: number): void {
    const { rock } = this;
    const exit = rock.step(intent, dt);
    this.attitude.copy(rock.attitude);
    this.position.copy(rock.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(rock.velocity);
    if (exit) {
      this.leaveTree(exit, rock.exitYaw);
      this.offBranch = true;
    }
    this.placeRoot();
    if (exit) return;
    if (this.river && rock.phase === 'hold' && rock.velocity.y < 0) {
      // Down into the water it lets go and floats.
      const water = this.swimmer.read(rock.centre.x, rock.centre.y, rock.centre.z);
      const floor = water && this.physics.floorBelow(rock.centre.x, rock.centre.y, rock.centre.z, 1);
      if (water && water.surface > rock.centre.y && (floor === null || water.surface - floor > swimmingConfig.enter)) {
        rock.drop();
        this.swimmer.enter(rock.centre, this.velocity, this.attitude, this.yaw);
        this.placeRoot();
        return;
      }
    }
    // The camera reads this as the way to look: into the rock, or on over the top of it.
    if (rock.phase === 'hold' || rock.phase === 'move' || rock.phase === 'windUp') this.yaw = rock.lookYaw;
    if (rock.phase === 'windUp') this.state = 'crouch';
    else if (rock.move) this.state = MOVE_STATE[rock.move.kind];
    else if (rock.phase !== 'hold') this.state = rock.phase === 'grab' ? 'grab' : 'dismount';
    else if (rock.headFirst && rock.forwardSpeed > 0) this.state = 'descend';
    else this.state = rock.forwardSpeed === 0 && rock.leftSpeed === 0 ? 'cling' : 'climb';
  }

  /** Clears everything that only means something off a tree. */
  private holdTree(): void {
    this.glider.stop();
    this.folded = this.offVine = false;
    this.crashed = 0;
    this.grounded = false;
    this.canClimb = false;
    this.aimed = false;
    this.crouchTime = -1;
    this.sinceJumpPressed = 1;
    this.sinceGrounded = 1;
    this.charge = this.bolt = 0;
    this.yawRate = 0;
    this.airProgress = this.landingIn = 0;
    this.groundNormal.copy(UP);
  }

  private stepClimb(intent: MoveIntent, dt: number): void {
    const { climber } = this;
    const exit = climber.step(intent, dt);
    this.attitude.copy(climber.attitude);
    this.position.copy(climber.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(climber.velocity);
    if (exit === 'branch') {
      this.state = 'pullUp';
      this.placeRoot();
      return;
    }
    if (exit) this.leaveTree(exit);
    this.placeRoot();
    if (exit) return;
    // The camera reads this as the way to look: into the bark.
    this.yaw = Math.atan2(-climber.normal.x, -climber.normal.z);
    if (climber.phase === 'windUp') this.state = 'crouch';
    else if (climber.move) this.state = MOVE_STATE[climber.move.kind];
    else if (climber.phase !== 'hold') this.state = climber.phase === 'grab' ? 'grab' : 'dismount';
    else if (climber.headFirst && climber.forwardSpeed > 0) this.state = 'descend';
    else this.state = climber.forwardSpeed === 0 && climber.leftSpeed === 0 ? 'cling' : 'climb';
  }

  private stepBranch(intent: MoveIntent, dt: number): void {
    const { branch } = this;
    const facing = this.yaw;
    const exit = branch.step(intent, dt);
    this.attitude.copy(branch.attitude);
    this.position.copy(branch.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(branch.velocity);
    // Upright on the trunk there is no level direction to face, so that part eases in.
    this.yaw = branch.move?.kind === 'pullUp' || branch.move?.kind === 'stepDown' || branch.move?.kind === 'settle'
      ? wrap(facing + angleBetween(facing, branch.yaw) * MathUtils.smoothstep(branch.progress, 0, 1) * 0.3)
      : branch.yaw;
    this.yawRate = approach(this.yawRate, angleBetween(facing, this.yaw) / dt, 60 * dt);
    if (exit) this.leaveBranch(exit, intent);
    this.placeRoot();
    if (exit) return;
    if (branch.phase === 'windUp') this.state = 'crouch';
    else if (branch.move) this.state = MOVE_STATE[branch.move.kind];
    else if (branch.crouched) this.state = branch.forwardSpeed > 0 ? 'crawl' : 'lurk';
    else if (branch.forwardSpeed === 0) this.state = 'perch';
    else this.state = branch.narrow > 0.5 ? 'balance' : branch.forwardSpeed > 2 ? 'sprint' : branch.forwardSpeed > 0.68 ? 'jog' : 'walk';
  }

  private leaveBranch(exit: BranchExit, intent: MoveIntent): void {
    const { branch, climber } = this;
    if (exit === 'trunk' && branch.junction) {
      climber.climbFrom(branch.junction.trunk, branch.centre, branch.velocity, branch.attitude, branchConfig.toTrunk.rise);
      this.yawRate = 0;
      this.state = 'grab';
      return;
    }
    if (exit === 'under') {
      this.state = 'pullUp';
      return;
    }
    this.offBranch = true;
    this.leftAttitude.copy(this.attitude);
    this.righting = 0;
    this.airTime = 0;
    this.sinceJumpPressed = 1;
    this.jumpCut = false;
    this.leaping = this.fullLeap = exit === 'leap';
    if (exit === 'drop') {
      this.rightingTime = climbingConfig.drop.turn;
      this.state = 'fall';
      return;
    }
    const { jump } = branchConfig;
    this.rightingTime = jump.turn;
    this.state = 'rise';
    const pushed = Math.hypot(intent.x, intent.z) > 0.3;
    const yaw = pushed ? Math.atan2(intent.x, intent.z) : this.yaw;
    const running = branch.forwardSpeed;
    const speed = Math.max(running + jump.boost, jump.speed);
    const helped = aimAtBranch(this.physics, this.limbs, branch.released, this.position, yaw, speed, pushed);
    this.aimed = helped !== null;
    if (helped) this.velocity.copy(helped);
    else if (pushed) this.velocity.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    else this.velocity.set(Math.sin(yaw) * running, 0, Math.cos(yaw) * running);
    if (helped || pushed) this.yaw = Math.atan2(this.velocity.x, this.velocity.z);
    this.velocity.y = jump.up;
    this.yawRate = 0;
  }

  private stepUnder(intent: MoveIntent, dt: number): void {
    const { under } = this;
    const { junction } = under;
    const facing = this.yaw;
    const exit = under.step(intent, dt);
    this.attitude.copy(under.attitude);
    this.position.copy(under.centre).addScaledVector(UP, -bodyHeight);
    this.velocity.copy(under.velocity);
    // Upright against the trunk there is no level direction to face yet.
    if (under.move?.kind !== 'reachUnder') this.yaw = under.yaw;
    this.yawRate = 0;
    if (exit === 'trunk' && junction) {
      this.yaw = facing;
      this.climber.climbFrom(junction.trunk, under.centre, under.velocity, under.attitude, -underConfig.toTrunk.drop);
      this.state = 'grab';
    } else if (exit === 'top') this.state = 'pullUp';
    else if (exit) {
      this.startFall(underConfig.drop.turn);
      this.fullLeap = this.leaping = false;
      this.state = 'fall';
    } else if (under.move) this.state = MOVE_STATE[under.move.kind];
    else this.state = under.forwardSpeed === 0 && under.leftSpeed === 0 ? 'cling' : 'climb';
    this.placeRoot();
  }

  private leaveTree(exit: ClimbExit, yaw = this.climber.exitYaw): void {
    this.offBranch = false;
    this.yaw = yaw;
    this.leftAttitude.copy(this.attitude);
    this.righting = 0;
    this.airTime = 0;
    this.sinceJumpPressed = 1;
    if (exit === 'stand') {
      this.righting = 1;
      this.grounded = true;
      this.state = 'idle';
      return;
    }
    this.rightingTime = exit === 'leap' ? climbingConfig.leap.turn : climbingConfig.drop.turn;
    this.leaping = this.fullLeap = exit === 'leap';
    this.jumpCut = false;
    this.state = exit === 'leap' ? 'rise' : 'fall';
  }

  /** Turns feet-down about the middle of the body, as a falling cat does. */
  private rightBody(dt: number): void {
    this.attitude.setFromAxisAngle(UP, this.yaw);
    if (this.righting < 1) {
      if (this.righting === 0) this.rightingTo.copy(this.leftAttitude);
      this.righting = Math.min(this.righting + dt / this.rightingTime, 1);
      this.upright.copy(this.attitude);
      const done = MathUtils.smoothstep(this.righting, 0, 1);
      if (this.rightingTo.dot(this.upright) < 0) negate(this.upright);
      this.rightingTo.copy(this.upright);
      const along = this.leftAttitude.dot(this.upright);
      if (along >= 0) this.attitude.slerpQuaternions(this.leftAttitude, this.upright, done);
      else slerpLongWay(this.attitude, this.leftAttitude, this.upright, along, done);
    }
    this.placeRoot();
  }

  private placeRoot(): void {
    this.root.copy(this.position);
    if (this.righting >= 1 && !this.onTree && !this.swinger.active && !this.glider.active && !this.swimmer.active) return;
    this.root.addScaledVector(UP, bodyHeight).sub(this.centre.copy(UP).applyQuaternion(this.attitude).multiplyScalar(bodyHeight));
  }

  private updateTimers(intent: MoveIntent, dt: number): void {
    this.sinceGrounded = this.grounded ? 0 : this.sinceGrounded + dt;
    this.sinceLanding += dt;
    this.sinceJumpPressed = intent.jumpPressed ? 0 : this.sinceJumpPressed + dt;
  }

  private steerOnGround(intent: MoveIntent, dt: number): void {
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    const speed = this.horizontalSpeed;
    let target = 0;
    let wantedRate = 0;
    let charging = false;
    if (push > 0.01) {
      const offCourse = angleBetween(this.yaw, Math.atan2(intent.x, intent.z));
      charging = intent.sprint && push > 0.3 && speed > config.speed.sprint * 0.85 && Math.abs(offCourse) < config.charge.straight;
      const { slow, fast, charging: flatOut, bolting } = config.turn;
      const limit = MathUtils.lerp(MathUtils.lerp(slow, fast, Math.min(speed / config.speed.sprint, 1)), MathUtils.lerp(flatOut, bolting, this.bolt), this.charge);
      wantedRate = MathUtils.clamp(offCourse * config.turn.response, -limit, limit);
      // Slows into sharp turns, then drives out of them.
      target = this.targetSpeed(push, intent.sprint) * Math.max(0.2, Math.cos(offCourse));
    }
    this.charge = approach(this.charge, charging ? 1 : 0, dt / (charging ? config.charge.build : config.charge.fade));
    const flying = charging && this.charge === 1;
    this.bolt = approach(this.bolt, flying ? 1 : 0, dt / (flying ? config.bolt.build : config.bolt.fade));
    this.yawRate = approach(this.yawRate, wantedRate, config.turn.acceleration * dt);
    this.yaw = wrap(this.yaw + this.yawRate * dt);

    const curve = push <= 0.01 ? config.coast : target > speed ? config.accelerate : config.brake;
    // From top speed he digs in harder, so letting go never carries him too far.
    const { charge, bolt } = config.speed;
    const most = push <= 0.01 ? MathUtils.lerp(curve.max, config.coast.bolting, MathUtils.smoothstep(speed, charge, bolt)) : curve.max;
    const change = MathUtils.clamp((target - speed) * curve.rate, -most, most);
    // The last crawl to a stop has no exponential tail.
    const next = target === 0 && speed < 0.12 ? 0 : speed + change * dt;
    this.velocity.set(Math.sin(this.yaw) * next, 0, Math.cos(this.yaw) * next);
  }

  private targetSpeed(push: number, sprint: boolean): number {
    const { walk, jog, sprint: fast } = config.speed;
    const { jogThreshold } = config;
    let speed: number;
    if (sprint && push > 0.3) {
      speed = MathUtils.lerp(fast, config.speed.charge, MathUtils.smoothstep(this.charge, 0, 1));
      speed = MathUtils.lerp(speed, config.speed.bolt, MathUtils.smoothstep(this.bolt, 0, 1));
    }
    else if (push < jogThreshold) speed = walk * Math.max(0.35, push / jogThreshold);
    else speed = MathUtils.lerp(walk, jog, Math.min((push - jogThreshold) / (0.95 - jogThreshold), 1));
    const rise = Math.sin(this.slopeAhead);
    return speed * this.waterSlows * (1 - rise * (rise > 0 ? config.slope.uphillPenalty : config.slope.downhillBonus));
  }

  /** Wading takes effort: 1 on dry ground, less as the water deepens. */
  private get waterSlows(): number {
    const { from, slowest } = swimmingConfig.wade;
    return this.wading <= from ? 1 : MathUtils.lerp(1, slowest, MathUtils.smoothstep(this.wading, from, swimmingConfig.enter));
  }

  /** Air control bends the path but never eats momentum. */
  private steerInAir(intent: MoveIntent, dt: number): void {
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    let wantedRate = 0;
    if (this.aimed) {
      const off = angleBetween(Math.atan2(this.velocity.x, this.velocity.z), Math.atan2(intent.x, intent.z));
      // Holding on towards the branch keeps the aim. Steering well away from it takes over.
      if (push < 0.3 || Math.abs(off) < 0.8) return;
      this.aimed = false;
    }
    if (push > 0.01) {
      const before = this.horizontalSpeed;
      this.velocity.x += intent.x * config.air.acceleration * dt;
      this.velocity.z += intent.z * config.air.acceleration * dt;
      const limit = Math.max(before, config.speed.jog);
      const after = this.horizontalSpeed;
      if (after > limit) {
        this.velocity.x *= limit / after;
        this.velocity.z *= limit / after;
      }
      const offCourse = angleBetween(this.yaw, Math.atan2(intent.x, intent.z));
      wantedRate = MathUtils.clamp(offCourse * 5, -config.air.turn, config.air.turn);
    }
    this.yawRate = approach(this.yawRate, wantedRate, config.turn.acceleration * 0.4 * dt);
    this.yaw = wrap(this.yaw + this.yawRate * dt);
  }

  private updateJump(intent: MoveIntent, dt: number): void {
    const { bufferTime, coyoteTime } = config.jump;
    if (this.crouchTime >= 0) {
      this.crouchTime += dt;
      if (this.crouchTime >= this.anticipation) this.launch(intent);
      return;
    }
    const canJump = this.grounded || (this.sinceGrounded < coyoteTime && this.velocity.y <= 0);
    if (canJump && this.sinceJumpPressed < bufferTime) {
      this.sinceJumpPressed = 1;
      // No time to crouch when already off the edge.
      if (this.grounded) {
        const { standing, running } = config.jump.anticipation;
        this.crouchTime = 0;
        this.anticipation = MathUtils.lerp(standing, running, Math.min(this.horizontalSpeed / config.speed.sprint, 1));
      }
      else this.launch(intent);
    }
  }

  private launch(intent: MoveIntent): void {
    const climbing = Math.max(0, Math.tan(this.slopeAhead) * this.horizontalSpeed);
    this.crouchTime = -1;
    this.grounded = false;
    this.sinceGrounded = 1;
    this.velocity.y = LAUNCH_SPEED + climbing * 0.3;
    this.leaping = true;
    this.fullLeap = false;
    this.airTime = 0;
    if (Math.hypot(intent.x, intent.z) > 0.3) {
      // A pounce goes somewhere: the hind legs drive forward as well as up.
      const speed = Math.max(this.horizontalSpeed + config.jump.pounceBoost, config.jump.pounceSpeed);
      this.velocity.x = Math.sin(this.yaw) * speed;
      this.velocity.z = Math.cos(this.yaw) * speed;
    }
    // A quick tap during the crouch is still a short hop.
    this.jumpCut = !intent.jumpHeld;
  }

  private applyGravity(intent: MoveIntent, dt: number): void {
    const { riseGravity, fallGravity, cutGravity, terminalSpeed } = config.jump;
    const rising = this.velocity.y > 0;
    if (rising && !intent.jumpHeld && !this.fullLeap) this.jumpCut = true;
    const gravity = rising ? riseGravity * (this.jumpCut ? cutGravity : 1) : fallGravity;
    this.velocity.y = Math.max(this.velocity.y - gravity * dt, -terminalSpeed);
  }

  /** Times the rest of the arc, so the pose can prepare for the real landing. */
  private predictLanding(dt: number): void {
    if (this.grounded) {
      this.airTime = 0;
      this.airProgress = 0;
      this.landingIn = 0;
      this.leaping = false;
      return;
    }
    this.airTime += dt;
    const { position, velocity } = this;
    // Look where the arc is heading, using the last estimate of how long is left.
    const ahead = Math.min(this.landingIn, 0.6);
    const ground = this.physics.heightBelow(position.x + velocity.x * ahead, position.y + 0.3, position.z + velocity.z * ahead, 12);
    const drop = Math.max(position.y - (ground ?? position.y - 12), 0);
    const { riseGravity, fallGravity } = config.jump;
    const up = Math.max(velocity.y, 0);
    const down = Math.max(-velocity.y, 0);
    const apex = drop + (up * up) / (2 * riseGravity);
    this.landingIn = up / riseGravity + (Math.sqrt(down * down + 2 * fallGravity * apex) - down) / fallGravity;
    // Stepping off an edge joins the arc half way, already coming down.
    const flown = this.leaping ? this.airTime : Math.max(this.airTime, this.landingIn);
    this.airProgress = Math.max(this.airProgress, flown / (flown + this.landingIn));
  }

  /** Moves in slices shorter than the body is thick, so nothing is skipped. */
  private move(dt: number): void {
    const slices = Math.max(1, Math.ceil((this.velocity.length() * dt) / 0.06));
    const slice = dt / slices;
    for (let i = 0; i < slices && !this.branch.active; i++) {
      if (this.grounded) this.slideAlongGround(slice);
      else this.fly(slice);
    }
  }

  private slideAlongGround(dt: number): void {
    // Speed is measured along the surface, so slopes don't add any.
    const along = Math.cos(this.slopeAhead);
    this.position.x += this.velocity.x * along * dt;
    this.position.z += this.velocity.z * along * dt;
    this.body.resolve(this.position, this.velocity, this.yaw, Math.tan(this.slopeAhead), true);

    const ground = this.sensor.read(this.position, config.body.snapDistance);
    if (ground?.walkable) {
      this.position.y = ground.height;
      this.groundNormal.copy(ground.normal);
    } else {
      this.leaveGround();
    }
  }

  private leaveGround(): void {
    this.grounded = false;
    this.crouchTime = -1;
    this.velocity.y = Math.min(0, Math.tan(this.slopeAhead) * this.horizontalSpeed);
    this.groundNormal.set(0, 1, 0);
  }

  private fly(dt: number): void {
    this.position.addScaledVector(this.velocity, dt);
    if (this.landOnBranch()) return;
    this.body.resolve(this.position, this.velocity, this.yaw, 0, false, MathUtils.smoothstep(this.righting, 0, 1));
    if (this.velocity.y > 0) return;
    const ground = this.sensor.read(this.position, 0.01);
    if (ground?.walkable && this.position.y <= ground.height + 0.01) this.touchDown(ground);
  }

  private landOnBranch(): boolean {
    this.centre.copy(this.position).addScaledVector(UP, bodyHeight);
    if (!this.branch.land({ centre: this.centre, attitude: this.attitude }, this.velocity)) return false;
    this.landingImpact = -this.velocity.y;
    this.landings++;
    this.sinceLanding = 0;
    this.righting = 1;
    this.leaping = false;
    this.holdTree();
    return true;
  }

  private touchDown(ground: GroundReading): void {
    if (this.glider.active) {
      this.glider.stop();
      this.startFall(0.25);
    }
    this.landingImpact = -this.velocity.y;
    this.landings++;
    this.sinceLanding = 0;
    this.grounded = true;
    this.position.y = ground.height;
    this.groundNormal.copy(ground.normal);
    this.velocity.y = 0;
    // Carry on in the direction of travel, unless nearly at right angles to it.
    const forward = this.velocity.x * Math.sin(this.yaw) + this.velocity.z * Math.cos(this.yaw);
    const kept = this.landingImpact > config.landing.hardImpact ? config.landing.hardSpeedKept : 1;
    const speed = Math.max(0, forward) * kept;
    this.velocity.set(Math.sin(this.yaw) * speed, 0, Math.cos(this.yaw) * speed);
  }

  private riseAlong(x: number, z: number): number {
    const n = this.groundNormal;
    return -(n.x * x + n.z * z) / Math.max(n.y, 0.2);
  }

  private stayInWorld(): void {
    const { position } = this;
    const distance = Math.hypot(position.x, position.z);
    if (distance > config.worldRadius) {
      position.x *= config.worldRadius / distance;
      position.z *= config.worldRadius / distance;
    }
    // Below everything, not only deep in a lake.
    if (position.y < -20 && position.y < groundHeight(position.x, position.z) - 5) {
      position.copy(this.spawn);
      this.velocity.set(0, 0, 0);
    }
  }
}

function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function angleBetween(from: number, to: number): number {
  return wrap(to - from);
}

function approach(value: number, target: number, step: number): number {
  return value + MathUtils.clamp(target - value, -step, step);
}
