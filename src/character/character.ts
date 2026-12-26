import { Vector3 } from 'three';
import type { CharacterMovement } from './characterMovement';
import type { MovementState } from './movementState';

/** What rendering is allowed to see: one smooth moment between two steps. */
export interface CharacterView {
  readonly position: Vector3;
  readonly groundNormal: Vector3;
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

/** Blends the last two physics steps so motion is smooth at any refresh rate. */
export class CharacterInterpolator {
  readonly view: CharacterView = {
    position: new Vector3(), groundNormal: new Vector3(0, 1, 0), yaw: 0, yawRate: 0, speed: 0,
    verticalSpeed: 0, grounded: false, state: 'fall', landingImpact: 0, landings: 0,
    launchProgress: 0, airProgress: 0, landingIn: 0,
  };
  private readonly previous = new Vector3();
  private previousYaw = 0;

  constructor(private readonly movement: CharacterMovement) {
    this.capture();
  }

  /** Call just before each physics step. */
  capture(): void {
    this.previous.copy(this.movement.position);
    this.previousYaw = this.movement.yaw;
  }

  update(alpha: number): CharacterView {
    const { movement, view } = this;
    view.position.lerpVectors(this.previous, movement.position, alpha);
    const turn = movement.yaw - this.previousYaw;
    view.yaw = this.previousYaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
    view.groundNormal.copy(movement.groundNormal);
    view.yawRate = movement.yawRate;
    view.speed = movement.horizontalSpeed;
    view.verticalSpeed = movement.velocity.y;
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

