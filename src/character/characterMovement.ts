import { MathUtils, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../data/climbing';
import { movementConfig as config } from '../data/movement';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { LimbIndex } from '../world/limbIndex';
import { BodyCollider } from './bodyCollider';
import { Climber, type ClimbExit, type ClimbIntent } from './climber';
import { type GroundReading, GroundSensor } from './groundSensor';
import { type MovementState, nextState } from './movementState';

/** What the player wants, already turned into world directions. */
export interface MoveIntent extends ClimbIntent {
  /** Desired direction on the ground, length 0..1. */
  x: number;
  z: number;
  jumpHeld: boolean;
}

const UP = new Vector3(0, 1, 0);
const { bodyHeight } = climbingConfig;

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
  /** True when the Climb button would do something. */
  canClimb = false;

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
  private jumpCut = false;
  /** 0 at an ordinary sprint, 1 flat out. Kept through a jump. */
  private charge = 0;
  /** A leap off a tree always goes its full height, however short the tap. */
  private fullLeap = false;
  /** Turning upright again after leaving a tree. */
  private readonly leftAttitude = new Quaternion();
  private readonly upright = new Quaternion();
  private righting = 1;
  private rightingTime = 1;
  private readonly centre = new Vector3();

  constructor(private readonly physics: PhysicsWorld, spawn: Vector3, limbs = new LimbIndex([])) {
    this.climber = new Climber(physics, limbs);
    this.sensor = new GroundSensor(physics);
    this.body = new BodyCollider(physics);
    this.spawn.copy(spawn);
    this.position.copy(spawn);
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** 0..1 through the push before take-off. */
  get launchProgress(): number {
    if (this.climber.phase === 'windUp') return this.climber.progress;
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

  step(intent: MoveIntent, dt: number): void {
    this.updateTimers(intent, dt);
    this.climber.tick(dt);
    if (!this.climber.active) this.tryClimb(intent);
    if (this.climber.active) this.stepClimb(intent, dt);
    else this.stepUpright(intent, dt);
  }

  private stepUpright(intent: MoveIntent, dt: number): void {
    if (this.grounded) this.steerOnGround(intent, dt);
    else this.steerInAir(intent, dt);
    this.updateJump(intent, dt);
    if (!this.grounded) this.applyGravity(intent, dt);
    this.move(dt);
    this.predictLanding(dt);
    this.stayInWorld();
    this.state = nextState(this.state, {
      grounded: this.grounded,
      crouching: this.crouchTime >= 0,
      horizontalSpeed: this.horizontalSpeed,
      verticalSpeed: this.velocity.y,
      timeSinceLanding: this.sinceLanding,
    });
    this.rightBody(dt);
  }

  private tryClimb(intent: MoveIntent): void {
    const { climber, centre } = this;
    centre.copy(this.position).addScaledVector(UP, bodyHeight);
    if (this.grounded) {
      const limb = climber.offer(centre, this.yaw);
      this.canClimb = limb !== null;
      if (!limb || !intent.actionPressed) return;
      climber.climbOn(limb, centre, this.velocity, this.attitude);
    } else {
      this.canClimb = false;
      if (!climber.catchInAir(centre, this.velocity, this.attitude, intent.x, intent.z)) return;
    }
    this.grounded = false;
    this.canClimb = false;
    this.crouchTime = -1;
    this.sinceJumpPressed = 1;
    this.sinceGrounded = 1;
    this.charge = 0;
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
    if (exit) this.leaveTree(exit);
    this.placeRoot();
    if (exit) return;
    // The camera reads this as the way to look: into the bark.
    this.yaw = Math.atan2(-climber.normal.x, -climber.normal.z);
    if (climber.phase === 'windUp') this.state = 'crouch';
    else if (climber.phase !== 'hold') this.state = climber.phase === 'grab' ? 'grab' : 'dismount';
    else this.state = climber.forwardSpeed === 0 && climber.leftSpeed === 0 ? 'cling' : 'climb';
  }

  private leaveTree(exit: ClimbExit): void {
    this.yaw = this.climber.exitYaw;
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
      this.righting = Math.min(this.righting + dt / this.rightingTime, 1);
      this.upright.copy(this.attitude);
      this.attitude.slerpQuaternions(this.leftAttitude, this.upright, MathUtils.smoothstep(this.righting, 0, 1));
    }
    this.placeRoot();
  }

  private placeRoot(): void {
    this.root.copy(this.position);
    if (this.righting >= 1 && !this.climber.active) return;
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
      const { slow, fast, charging: flatOut } = config.turn;
      const limit = MathUtils.lerp(MathUtils.lerp(slow, fast, Math.min(speed / config.speed.sprint, 1)), flatOut, this.charge);
      wantedRate = MathUtils.clamp(offCourse * config.turn.response, -limit, limit);
      // Slows into sharp turns, then drives out of them.
      target = this.targetSpeed(push, intent.sprint) * Math.max(0.2, Math.cos(offCourse));
    }
    this.charge = approach(this.charge, charging ? 1 : 0, dt / (charging ? config.charge.build : config.charge.fade));
    this.yawRate = approach(this.yawRate, wantedRate, config.turn.acceleration * dt);
    this.yaw = wrap(this.yaw + this.yawRate * dt);

    const curve = push <= 0.01 ? config.coast : target > speed ? config.accelerate : config.brake;
    const change = MathUtils.clamp((target - speed) * curve.rate, -curve.max, curve.max);
    // The last crawl to a stop has no exponential tail.
    const next = target === 0 && speed < 0.12 ? 0 : speed + change * dt;
    this.velocity.set(Math.sin(this.yaw) * next, 0, Math.cos(this.yaw) * next);
  }

  private targetSpeed(push: number, sprint: boolean): number {
    const { walk, jog, sprint: fast } = config.speed;
    const { jogThreshold } = config;
    let speed: number;
    if (sprint && push > 0.3) speed = MathUtils.lerp(fast, config.speed.charge, MathUtils.smoothstep(this.charge, 0, 1));
    else if (push < jogThreshold) speed = walk * Math.max(0.35, push / jogThreshold);
    else speed = MathUtils.lerp(walk, jog, Math.min((push - jogThreshold) / (0.95 - jogThreshold), 1));
    const rise = Math.sin(this.slopeAhead);
    return speed * (1 - rise * (rise > 0 ? config.slope.uphillPenalty : config.slope.downhillBonus));
  }

  /** Air control bends the path but never eats momentum. */
  private steerInAir(intent: MoveIntent, dt: number): void {
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    let wantedRate = 0;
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
    for (let i = 0; i < slices; i++) {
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
    this.body.resolve(this.position, this.velocity, this.yaw, 0, false, MathUtils.smoothstep(this.righting, 0, 1));
    if (this.velocity.y > 0) return;
    const ground = this.sensor.read(this.position, 0.01);
    if (ground?.walkable && this.position.y <= ground.height + 0.01) this.touchDown(ground);
  }

  private touchDown(ground: GroundReading): void {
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
    if (position.y < -20) {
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
