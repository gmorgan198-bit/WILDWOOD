import { type Bone, Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';
import { Spring } from './spring';

const SPINE = ['spine1', 'spine2', 'chest'] as const;
const TAIL_BONES = 7;
const euler = new Euler(0, 0, 0, 'YXZ');
const extra = new Quaternion();

function add(bone: Bone, pitch: number, yaw = 0, roll = 0): void {
  bone.quaternion.multiply(extra.setFromEuler(euler.set(pitch, yaw, roll)));
}

/** Motion layered over the clips: gaze, spine bend, tail, ears and blinking. */
export class SecondaryMotion {
  private readonly tailYaw: Spring[] = [];
  private readonly tailPitch: Spring[] = [];
  private readonly spineYaw = new Spring(120, 20);
  private readonly headYaw = new Spring(70, 15);
  private readonly headPitch = new Spring(70, 15);
  private glance = 0;
  private glancePitch = 0;
  private untilGlance = 2;
  private untilBlink = 1.5;
  private blinkClock = 1;
  private readonly earFlick = [new Spring(260, 18), new Spring(260, 18)];
  private untilFlick = 3;
  private lean = 0;
  private afloat = 0;

  constructor(private readonly rig: CreatureRig) {
    const { stiffness, damping } = config.tail;
    for (let i = 0; i < TAIL_BONES; i++) {
      // Each segment is looser than the last, so motion travels to the tip.
      const loose = 1 - i * 0.1;
      this.tailYaw.push(new Spring(stiffness * loose, damping * loose));
      this.tailPitch.push(new Spring(stiffness * loose, damping * loose));
    }
  }

  /** @param bodyPitch current tilt of the whole body, which the head partly cancels. */
  update(view: CharacterView, bodyPitch: number, seconds: number): void {
    this.warp(view, seconds);
    this.bendSpine(view, seconds);
    this.moveHead(view, bodyPitch, seconds);
    this.moveTail(view, seconds);
    this.moveEars(seconds);
    this.blink(seconds);
  }

  /** The limb inside a turn drops and the outer one lifts, which warps the membranes. */
  private warp(view: CharacterView, seconds: number): void {
    const { glide } = view;
    this.lean = MathUtils.damp(this.lean, glide.active ? glide.bank * config.glide.warp * (1 - glide.landing) : 0, 12, seconds);
    if (Math.abs(this.lean) < 0.001) return;
    for (const side of ['L', 'R']) {
      add(this.rig.bone(`upperArm${side}`), 0, 0, this.lean);
      add(this.rig.bone(`thigh${side}`), 0, 0, this.lean * 0.7);
    }
  }

  private bendSpine(view: CharacterView, seconds: number): void {
    const { perTurnRate, max } = config.spineTurn;
    const bend = this.spineYaw.update(MathUtils.clamp(view.yawRate * perTurnRate, -max, max), seconds);
    for (const name of SPINE) add(this.rig.bone(name), 0, bend);
  }

  /** Looks into turns, and glances around when there is nothing to do. */
  private moveHead(view: CharacterView, bodyPitch: number, seconds: number): void {
    this.untilGlance -= seconds;
    if (this.untilGlance <= 0) {
      this.untilGlance = 1.4 + Math.random() * 3.5;
      const settle = Math.random() < 0.35;
      this.glance = settle ? 0 : (Math.random() - 0.5) * 1.5;
      this.glancePitch = settle ? 0 : (Math.random() - 0.6) * 0.4;
    }
    const calm = 1 - MathUtils.smoothstep(view.speed, 0.1, 1.5);
    const { perTurnRate, max } = config.look;
    const intoTurn = MathUtils.clamp(view.yawRate * perTurnRate, -max, max);
    const yaw = this.headYaw.update(intoTurn + this.glance * calm, seconds);
    const pitch = this.headPitch.update(this.glancePitch * calm, seconds) - bodyPitch * 0.5;
    add(this.rig.bone('neck'), pitch * 0.35, yaw * 0.4);
    add(this.rig.bone('head'), pitch * 0.65, yaw * 0.6, -yaw * 0.12);
  }

  /** Swings out of turns and streams against vertical motion, as a counterweight. */
  private moveTail(view: CharacterView, seconds: number): void {
    const { glide, swim } = view;
    this.afloat = MathUtils.damp(this.afloat, swim.active ? 1 : 0, 8, seconds);
    const { steer: helm, roll } = config.swim;
    const { tailSide, tailLift, fork } = config.glide;
    // In a glide it is a rudder instead: over to the inside of the turn, and up to pitch up.
    const swing = glide.active ? -glide.rudder * tailSide
      // Water pushes back, so it leans into the turn like a rudder.
      : swim.active ? view.yawRate * helm
      : -view.yawRate * config.tail.swing * MathUtils.lerp(0.6, 1, Math.min(view.speed / 4, 1));
    const lift = glide.active ? (glide.attack - 0.52) * tailLift * 4 : swim.active ? MathUtils.clamp(-view.verticalSpeed * config.swim.lift, -0.1, 0.1) : MathUtils.clamp(-view.verticalSpeed * config.tail.lift, -0.2, 0.2);
    for (let i = 0; i < TAIL_BONES; i++) {
      const yaw = (this.tailYaw[i] as Spring).update(swing, seconds);
      const pitch = (this.tailPitch[i] as Spring).update(lift * (0.4 + i * 0.12), seconds);
      const [up, side] = [MathUtils.clamp(pitch, -0.3, 0.3), MathUtils.clamp(yaw, -config.tail.maxSwing, config.tail.maxSwing)];
      // Swimming at the surface the tail is on edge, but it still steers sideways.
      const edge = (this.afloat * (1 - swim.under) * roll * (i + 1)) / TAIL_BONES;
      const [sin, cos] = [Math.sin(edge), Math.cos(edge)];
      add(this.rig.bone(`tail${i + 1}`), up * cos + side * sin, side * cos - up * sin);
    }
    // The fork opens in the air, ready to steer.
    const open = view.grounded || view.climb.phase !== 'off' || view.swing.vine ? 0 : swim.active ? config.swim.fork : MathUtils.lerp(0.18, fork, glide.active ? glide.open : 0);
    const steer = MathUtils.clamp(view.yawRate * 0.08, -0.25, 0.25);
    add(this.rig.bone('rudderL'), 0, open, steer);
    add(this.rig.bone('rudderR'), 0, -open, steer);
  }

  private moveEars(seconds: number): void {
    this.untilFlick -= seconds;
    if (this.untilFlick <= 0) {
      this.untilFlick = 1.5 + Math.random() * 4;
      const ear = this.earFlick[Math.random() < 0.5 ? 0 : 1] as Spring;
      ear.velocity += 7;
    }
    const [left, right] = this.earFlick as [Spring, Spring];
    add(this.rig.bone('earL'), 0, left.update(0, seconds));
    add(this.rig.bone('earR'), 0, -right.update(0, seconds));
  }

  private blink(seconds: number): void {
    const { everySeconds, closedRadians, seconds: length } = config.blink;
    this.untilBlink -= seconds;
    this.blinkClock += seconds;
    if (this.untilBlink <= 0) {
      this.untilBlink = MathUtils.lerp(everySeconds[0], everySeconds[1], Math.random());
      this.blinkClock = 0;
    }
    const closed = Math.sin(Math.PI * Math.min(this.blinkClock / length, 1)) * closedRadians;
    this.lid('lidL', 1, closed);
    this.lid('lidR', -1, closed);
  }

  private readonly lidAxis = new Vector3();

  /** Lids hinge across the eye, which faces outwards. */
  private lid(name: string, side: number, angle: number): void {
    this.lidAxis.set(0.76, 0, -0.66 * side).normalize();
    this.rig.bone(name).quaternion.multiply(extra.setFromAxisAngle(this.lidAxis, angle));
  }
}
