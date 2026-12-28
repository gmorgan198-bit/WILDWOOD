import { Quaternion, Vector3 } from 'three';
import type { Limb } from '../world/limb';
import type { Vine } from '../world/vine';
import type { ClimbPhase } from './climber';
import type { TreeMove } from './treeMove';
import type { CharacterMovement } from './characterMovement';
import type { MovementState } from './movementState';
import { howFarBelow } from './underClimber';

/** What rendering is allowed to see: one smooth moment between two steps. */
export interface CharacterView {
  readonly position: Vector3;
  readonly groundNormal: Vector3;
  /** Where the soles rest and how the body is turned. Differs from position and yaw only on and just off a tree. */
  readonly root: Vector3;
  readonly attitude: Quaternion;
  readonly climb: ClimbView;
  readonly glide: GlideView;
  readonly swing: SwingView;
  readonly swim: SwimView;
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

/** Membranes and flight. All 0..1 unless noted. */
export interface GlideView {
  active: boolean;
  open: number;
  /** Radians the membranes meet the air at. */
  attack: number;
  /** Radians of lean to the right, and the tail's push, -1..1. */
  bank: number;
  rudder: number;
  landing: number;
  dive: number;
  /** Lift in body weights. */
  load: number;
}

/** Holding a vine. */
export interface SwingView {
  vine: Vine | null;
  /** Distance from the top of the vine to the paws. */
  hands: number;
  /** Speed the way it is facing. */
  forward: number;
  /** How far between two steps this moment is, for drawing the vine. */
  alpha: number;
  /** The vine it is flying to, 0..1 as the paws go out, and how far down it they will hold. */
  coming: Vine | null;
  stretch: number;
  reach: number;
}

/** In and around water. */
export interface SwimView {
  active: boolean;
  /** Height of the surface here, and water over the soles. */
  surface: number;
  wading: number;
  /** 0 at the surface, 1 under water. */
  under: number;
  /** 0..1 through a stroke, and how hard it swims. */
  stroke: number;
  effort: number;
  /** Counts each time it breaks the surface, and how fast it went in. */
  splashes: number;
  splashSpeed: number;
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
  /** On top of a branch rather than clinging to a trunk. */
  onBranch: boolean;
  headFirst: boolean;
  crouched: boolean;
  /** 1 on a branch thin enough to need balancing. */
  narrow: number;
  /** 1 hanging upside down beneath a branch, 0 anywhere else. */
  below: number;
  /** Just came out from the trunk and is still going, so the camera should come round behind. */
  comingRound: boolean;
  /** The planned move under way in the `move` phase. */
  move: TreeMove | null;
}

/** Blends the last two physics steps so motion is smooth at any refresh rate. */
export class CharacterInterpolator {
  readonly view: CharacterView = {
    position: new Vector3(), groundNormal: new Vector3(0, 1, 0), yaw: 0, yawRate: 0, speed: 0,
    verticalSpeed: 0, grounded: false, state: 'fall', landingImpact: 0, landings: 0,
    launchProgress: 0, airProgress: 0, landingIn: 0, root: new Vector3(), attitude: new Quaternion(),
    climb: { phase: 'off', limb: null, progress: 0, forward: 0, left: 0, onBranch: false, headFirst: false, crouched: false, narrow: 0, below: 0, comingRound: false, move: null },
    glide: { active: false, open: 0, attack: 0, bank: 0, rudder: 0, landing: 0, dive: 0, load: 0 },
    swing: { vine: null, hands: 0, forward: 0, alpha: 0, coming: null, stretch: 0, reach: 0 },
    swim: { active: false, surface: 0, wading: 0, under: 0, stroke: 0, effort: 0, splashes: 0, splashSpeed: 0 },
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
    const { branch, under } = movement;
    const climber = under.active ? under : movement.rock.active ? movement.rock : movement.climber;
    const { climb } = view;
    const held = branch.active ? branch : climber;
    climb.phase = held.phase;
    climb.limb = held.limb;
    climb.progress = held.progress;
    climb.forward = held.forwardSpeed;
    climb.left = branch.active ? 0 : climber.leftSpeed;
    climb.move = held.move;
    climb.onBranch = branch.active;
    climb.headFirst = climber !== under && climber.active && (climber as typeof movement.climber).headFirst;
    climb.below = under.active || branch.move?.kind === 'swingUp' ? howFarBelow(climb.move, climb.progress, view.attitude) : 0;
    climb.comingRound = under.carried;
    climb.crouched = branch.crouched;
    climb.narrow = branch.active ? branch.narrow : 0;
    const { glider, swinger, swimmer } = movement;
    const { glide, swing, swim } = view;
    swim.active = swimmer.active;
    swim.wading = movement.wading;
    if (swimmer.active) swim.surface = swimmer.surface;
    else if (movement.wading > 0) swim.surface = movement.position.y + movement.wading;
    swim.under = swimmer.under;
    swim.stroke = swimmer.stroke;
    swim.effort = swimmer.effort;
    swim.splashes = movement.splashes;
    swim.splashSpeed = movement.splashSpeed;
    glide.active = glider.active;
    glide.open = glider.open;
    glide.attack = glider.attack;
    glide.bank = glider.bank;
    glide.rudder = glider.rudder;
    glide.landing = glider.landing;
    glide.dive = glider.dive;
    glide.load = glider.load;
    swing.vine = swinger.vine;
    swing.hands = swinger.hands;
    swing.forward = swinger.active ? swinger.forwardSpeed : 0;
    swing.alpha = alpha;
    swing.coming = swinger.coming;
    swing.stretch = swinger.stretch;
    swing.reach = swinger.coming ? swinger.target.distanceTo(swinger.coming.anchor) : 0;
    const turn = movement.yaw - this.previousYaw;
    view.yaw = this.previousYaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
    view.groundNormal.copy(movement.groundNormal);
    view.yawRate = movement.yawRate;
    view.speed = movement.onTree ? Math.hypot(climb.forward, climb.left) : movement.horizontalSpeed;
    view.verticalSpeed = movement.onTree ? 0 : movement.velocity.y;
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

