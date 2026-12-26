import { Quaternion, Vector3 } from 'three';
import type { Limb } from '../world/limb';
import type { ClimbPhase } from './climber';
import type { CharacterMovement } from './characterMovement';
import type { MovementState } from './movementState';

/** What rendering is allowed to see: one smooth moment between two steps. */
export interface CharacterView {
  readonly position: Vector3;
  readonly groundNormal: Vector3;
  /** Where the soles rest and how the body is turned. Differs from position and yaw only on and just off a tree. */
  readonly root: Vector3;
  readonly attitude: Quaternion;
  readonly climb: ClimbView;
  yaw: number;
  yawRate: number;
  speed: number;
  verticalSpeed: number;
  grounded: boolean;
  state: MovementState;
  landingImpact: number;
  landings: number;
  /** 0..1 through the take-off push, then through the flight. */
  launchProgress: number;
  airProgress: number;
  landingIn: number;
}

/** The part of the view that only matters on a tree. */
export interface ClimbView {
  phase: ClimbPhase;
  limb: Limb | null;
  /** 0..1 through a grab, wind-up or dismount. */
  progress: number;
  /** Speeds in the body's own directions. */
  forward: number;
  left: number;
}

/** Blends the last two physics steps so motion is smooth at any refresh rate. */
export class CharacterInterpolator {
  readonly view: CharacterView = {
    position: new Vector3(), groundNormal: new Vector3(0, 1, 0), yaw: 0, yawRate: 0, speed: 0,
    verticalSpeed: 0, grounded: false, state: 'fall', landingImpact: 0, landings: 0,
    launchProgress: 0, airProgress: 0, landingIn: 0, root: new Vector3(), attitude: new Quaternion(),
    climb: { phase: 'off', limb: null, progress: 0, forward: 0, left: 0 },
  };
  private readonly previous = new Vector3();
  private readonly previousRoot = new Vector3();
  private readonly previousAttitude = new Quaternion();
  private previousYaw = 0;

  constructor(private readonly movement: CharacterMovement) {
    this.capture();
  }

  /** Call just before each physics step. */
  capture(): void {
    this.previous.copy(this.movement.position);
    this.previousRoot.copy(this.movement.root);
    this.previousAttitude.copy(this.movement.attitude);
    this.previousYaw = this.movement.yaw;
  }

  update(alpha: number): CharacterView {
    const { movement, view } = this;
    view.position.lerpVectors(this.previous, movement.position, alpha);
    view.root.lerpVectors(this.previousRoot, movement.root, alpha);
    view.attitude.slerpQuaternions(this.previousAttitude, movement.attitude, alpha);
    const { climber } = movement;
    view.climb.phase = climber.phase;
    view.climb.limb = climber.limb;
    view.climb.progress = climber.progress;
    view.climb.forward = climber.forwardSpeed;
    view.climb.left = climber.leftSpeed;
    const turn = movement.yaw - this.previousYaw;
    view.yaw = this.previousYaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
    view.groundNormal.copy(movement.groundNormal);
    view.yawRate = movement.yawRate;
    view.speed = climber.active ? Math.hypot(climber.forwardSpeed, climber.leftSpeed) : movement.horizontalSpeed;
    view.verticalSpeed = climber.active ? 0 : movement.velocity.y;
    view.grounded = movement.grounded;
    view.state = movement.state;
    view.landingImpact = movement.landingImpact;
    view.landings = movement.landings;
    view.launchProgress = movement.launchProgress;
    view.airProgress = movement.airProgress;
    view.landingIn = movement.landingIn;
    return view;
  }
}

