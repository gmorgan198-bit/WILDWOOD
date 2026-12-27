import { Euler, MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { LimbIndex } from '../../world/limbIndex';
import type { CharacterView } from '../character';
import { ClipBlender } from './clipBlender';
import type { CreatureRig } from './creatureRig';
import { FootPlacement } from './footPlacement';
import { GripPlacement } from './gripPlacement';
import { Membrane } from './membrane';
import { SecondaryMotion } from './secondaryMotion';
import { Spring } from './spring';
import { TailGuard } from './tailGuard';
import { VineGrip } from './vineGrip';

/** Roughly the middle of the body, which is what it turns about in the air. */
const CENTRE = new Vector3(0, 0.26, 0);

/**
 * Draws the character's state. Layers run in order: clips, secondary motion,
 * body tilt, foot placement, then membranes on the finished pose.
 */
export class CreatureAnimator {
  readonly node = new Object3D();
  private readonly body = new Object3D();
  private readonly clips: ClipBlender;
  private readonly secondary: SecondaryMotion;
  private readonly feet: FootPlacement;
  private readonly grip: GripPlacement;
  private readonly tail: TailGuard;
  private readonly membrane: Membrane;
  private readonly vineGrip: VineGrip;
  private hanging = 0;

  private readonly pitch = new Spring(130, 21);
  private readonly roll = new Spring(130, 21);
  private readonly slopePitch = new Spring(160, 25);
  private readonly slopeRoll = new Spring(160, 25);
  private lastSpeed = 0;
  private acceleration = 0;
  private airborne = 0;
  private readonly euler = new Euler(0, 0, 0, 'XZY');
  private readonly turn = new Quaternion();
  private readonly shift = new Vector3();

  constructor(rig: CreatureRig, physics: PhysicsWorld, limbs: LimbIndex) {
    this.clips = new ClipBlender(rig);
    this.secondary = new SecondaryMotion(rig);
    this.feet = new FootPlacement(rig, physics);
    this.grip = new GripPlacement(rig, physics);
    this.tail = new TailGuard(rig, physics, limbs);
    this.vineGrip = new VineGrip(rig);
    this.membrane = new Membrane(rig);
    this.body.add(rig.model, this.membrane.node);
    this.node.add(this.body);
  }

  update(view: CharacterView, seconds: number): void {
    if (seconds <= 0) return;
    this.node.position.copy(view.root);
    this.node.quaternion.copy(view.attitude);
    this.hanging = MathUtils.damp(this.hanging, view.swing.vine ? 1 : 0, 9, seconds);
    if (this.hanging > 0.001) this.node.position.addScaledVector(this.shift.set(0, 1, 0).applyQuaternion(view.attitude), this.hanging * config.swing.clear);
    this.clips.update(view, seconds);
    this.secondary.update(view, this.pitch.value, seconds);
    this.tilt(view, seconds);
    this.node.updateMatrixWorld(true);
    this.feet.update(this.body, view, seconds);
    this.grip.update(this.body, view, this.clips, seconds);
    this.vineGrip.update(view, seconds);
    this.tail.update(view, seconds);
    this.membrane.update(this.body, view, seconds);
  }

  /** Follows the slope, leans into turns and acceleration, noses along a leap. */
  private tilt(view: CharacterView, seconds: number): void {
    const change = MathUtils.clamp((view.speed - this.lastSpeed) / seconds, -14, 14);
    this.lastSpeed = view.speed;
    this.acceleration = MathUtils.damp(this.acceleration, view.grounded ? change : 0, 9, seconds);
    // Gliding and swinging turn the whole body, so nothing is added to it here.
    const climbing = view.climb.phase !== 'off' || view.glide.active || view.swing.vine !== null || view.swim.active;
    this.airborne = MathUtils.damp(this.airborne, view.grounded || climbing ? 0 : 1, 10, seconds);

    const { lean } = config;
    const weight = MathUtils.clamp(view.speed / 3, 0.15, 1) * (1 + 0.6 * MathUtils.smoothstep(view.speed, 5.2, 8.6));
    const roll = view.glide.active || view.swing.vine || view.swim.active ? 0 : MathUtils.clamp(-view.yawRate * lean.perTurnRate * weight, -lean.max, lean.max);
    const push = MathUtils.clamp(-this.acceleration * lean.perAcceleration, -lean.maxPitch, lean.maxPitch);
    const arc = view.grounded || climbing ? 0 : -Math.atan2(view.verticalSpeed, Math.max(view.speed, 2.6)) * (view.verticalSpeed > 0 ? config.arc.rising : config.arc.falling);

    const n = view.groundNormal;
    const sin = Math.sin(view.yaw);
    const cos = Math.cos(view.yaw);
    const slopePitch = Math.atan2(n.x * sin + n.z * cos, n.y);
    const slopeRoll = -Math.atan2(n.x * cos - n.z * sin, n.y);

    this.euler.set(
      this.pitch.update(push + arc, seconds) + this.slopePitch.update(slopePitch, seconds) * 0.92,
      0,
      this.roll.update(roll, seconds) + this.slopeRoll.update(slopeRoll, seconds) * 0.6,
    );
    this.turn.setFromEuler(this.euler);
    this.body.quaternion.copy(this.turn);
    // Turn about the feet on the ground, about the middle in the air.
    this.shift.copy(CENTRE).sub(this.body.position.copy(CENTRE).applyQuaternion(this.turn));
    this.body.position.copy(this.shift).multiplyScalar(this.airborne);
  }
}
