import { MathUtils, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../data/climbing';
import { swimmingConfig as config } from '../data/swimming';
import type { PhysicsWorld } from '../physics/physicsWorld';
import type { River, WaterReading } from '../world/river';
import type { BodyCollider } from './bodyCollider';

export interface SwimIntent {
  x: number;
  z: number;
  sprint: boolean;
  jumpPressed: boolean;
  upHeld: boolean;
  downHeld: boolean;
}

/** Why it stopped swimming: feet on the bottom, leapt out, or no water left around it. */
export type SwimExit = 'stand' | 'leap' | 'air';

const { bodyHeight } = climbingConfig;
const UP = new Vector3(0, 1, 0);
const PITCH = new Vector3(1, 0, 0);
const ROLL = new Vector3(0, 0, 1);

/**
 * Swimming: weight, lift from however much of the body is under, drag against the moving
 * water, and the push of its own strokes. Currents carry it because drag is measured
 * against them, so nothing else needs to know about them.
 */
export class Swimmer {
  active = false;
  readonly centre = new Vector3();
  readonly velocity = new Vector3();
  readonly attitude = new Quaternion();
  yaw = 0;
  yawRate = 0;
  /** Depth of the middle of the body below the surface, negative above it. */
  depth = 0;
  /** Height of the surface here. */
  surface = 0;
  /** 0 at the surface, 1 swimming under water. */
  under = 0;
  /** Share of the body in the water. */
  submerged = 0;
  /** 0..1 through a tail beat, and how hard it is swimming. */
  stroke = 0;
  effort = 0;
  /** Holding itself under, until it comes up again. */
  private diving = false;
  /** 0 floating with full lungs, 1 holding itself down. */
  private held = 0;
  private sinceEntry = 9;
  private pitch = 0;
  private roll = 0;
  private readonly rel = new Vector3();
  private readonly feet = new Vector3();
  private readonly turn = new Quaternion();
  private readonly part = new Quaternion();

  constructor(private readonly physics: PhysicsWorld, private readonly body: BodyCollider, private readonly river: River | null) {}

  /** The water at a place, if any. */
  read(x: number, y: number, z: number): WaterReading | null {
    return this.river?.read(x, y, z) ?? null;
  }

  enter(centre: Vector3, velocity: Vector3, attitude: Quaternion, yaw: number): void {
    this.active = true;
    this.centre.copy(centre);
    this.velocity.copy(velocity);
    this.attitude.copy(attitude);
    this.yaw = yaw;
    this.yawRate = this.effort = this.sinceEntry = this.under = this.held = 0;
    this.diving = false;
    // Nose the way it is going, so a plunge goes in head first.
    this.pitch = MathUtils.clamp(Math.atan2(velocity.y, Math.max(Math.hypot(velocity.x, velocity.z), 1.5)), -1, 0.4);
    this.roll = 0;
    this.stroke = 0.2;
  }

  leave(): void {
    this.active = false;
    this.under = this.submerged = this.effort = 0;
  }

  step(intent: SwimIntent, dt: number): SwimExit | null {
    this.sinceEntry += dt;
    const { centre, velocity } = this;
    const water = this.read(centre.x, centre.y, centre.z);
    if (!water) {
      this.leave();
      return 'air';
    }
    this.surface = water.surface;
    this.depth = water.surface - centre.y;
    this.submerged = this.wetShare(water.surface);
    if (intent.downHeld) this.diving = true;
    else if (this.depth < 0.2 || (intent.upHeld && this.depth < 0.35)) this.diving = false;
    this.held = MathUtils.damp(this.held, this.diving ? 1 : 0, 6, dt);
    this.under = MathUtils.damp(this.under, this.diving ? 1 : MathUtils.smoothstep(this.depth, 0.3, 0.7), 6, dt);

    if (intent.jumpPressed && !this.diving && this.depth < 0.24 && this.sinceEntry > config.leap.pause) {
      const { up, forward } = config.leap;
      const speed = Math.max(velocity.x * Math.sin(this.yaw) + velocity.z * Math.cos(this.yaw), forward);
      velocity.set(Math.sin(this.yaw) * speed, up, Math.cos(this.yaw) * speed);
      this.leave();
      return 'leap';
    }
    this.steer(intent, dt);
    this.push(intent, water, dt);
    this.move(dt);
    this.turnBody(dt);
    if (velocity.y > config.breach && this.depth < -0.06) {
      this.leave();
      return 'air';
    }
    if (this.under > 0.4 || velocity.y > 0.6) return null;
    const floor = this.physics.floorBelow(centre.x, centre.y + 0.3, centre.z, 4);
    if (floor === null || water.surface - floor > config.stand) return null;
    this.leave();
    return 'stand';
  }

  /** Share of the body below the surface, from three balls. */
  private wetShare(surface: number): number {
    let [wet, all] = [0, 0];
    for (const { forward, up, radius } of config.body) {
      const sunk = MathUtils.clamp(surface - (this.centre.y + up + Math.sin(this.pitch) * forward) + radius, 0, radius * 2);
      wet += sunk * sunk * (3 * radius - sunk) * (Math.PI / 3);
      all += (4 / 3) * Math.PI * radius ** 3;
    }
    return wet / all;
  }

  private steer(intent: SwimIntent, dt: number): void {
    const push = Math.hypot(intent.x, intent.z);
    const limit = MathUtils.lerp(config.turn.surface, config.turn.under, this.under);
    const off = push > 0.15 ? wrap(Math.atan2(intent.x, intent.z) - this.yaw) : 0;
    const wanted = MathUtils.clamp(off * config.turn.response, -limit, limit);
    this.yawRate += MathUtils.clamp(wanted - this.yawRate, -config.turn.acceleration * dt, config.turn.acceleration * dt);
    this.yaw = wrap(this.yaw + this.yawRate * dt);
  }

  private push(intent: SwimIntent, water: WaterReading, dt: number): void {
    const { velocity, rel, submerged, under } = this;
    const { drag, thrust, buoyancy, stroke } = config;
    const push = Math.min(Math.hypot(intent.x, intent.z), 1);
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    const facing = push > 0.15 ? Math.max(Math.cos(Math.atan2(intent.x, intent.z) - this.yaw), 0.15) : 0;
    const climb = Number(intent.upHeld) - Number(intent.downHeld);
    const fast = intent.sprint && push > 0.3 ? 1 : 0;
    const strength = MathUtils.lerp(thrust.paddle[fast], thrust.swim[fast], under) * push * facing;
    this.effort = MathUtils.damp(this.effort, Math.min(strength / thrust.paddle[1] + Math.abs(climb) * 0.35 * under, 1), 5, dt);
    const slowest = MathUtils.lerp(stroke.surface[0], stroke.under[0], under);
    const fastest = MathUtils.lerp(stroke.surface[1], stroke.under[1], under);
    this.stroke = (this.stroke + MathUtils.lerp(slowest, fastest, Math.sqrt(this.effort)) * dt) % 1;
    // It surges as the tail sweeps through the middle, where it moves fastest, and coasts at each end.
    const beat = this.stroke * Math.PI * 2 - stroke.lag;
    const pulse = 1 - stroke.pulse * Math.cos(beat * 2) + stroke.down * under * Math.sin(beat);

    // Drag is against the water, not the ground, so a current carries it along.
    rel.set(velocity.x - water.flowX, velocity.y, velocity.z - water.flowZ);
    const along = rel.x * sin + rel.z * cos;
    const across = rel.x * cos - rel.z * sin;
    const waves = drag.surface * (1 - under);
    const slow = (speed: number, [steady, square]: readonly [number, number], extra = 0): number =>
      // Never more than would stop it dead within the step.
      -speed * Math.min((steady + (square + extra) * Math.abs(speed)) * submerged, 0.8 / dt);
    const forward = slow(along, drag.along, waves) + strength * pulse * Math.min(submerged * 1.6, 1);
    const sideways = slow(across, drag.across);
    const lift = config.gravity * (MathUtils.lerp(buoyancy.floating, buoyancy.under, this.held) * submerged - 1);
    const vertical = lift + slow(rel.y, drag.upright) + climb * thrust.vertical * submerged * (climb < 0 ? 1 : under) - water.down * submerged;
    velocity.x += (sin * forward + cos * sideways) * dt;
    velocity.z += (cos * forward - sin * sideways) * dt;
    velocity.y += vertical * dt;
  }

  private move(dt: number): void {
    const { centre, velocity, feet } = this;
    const slices = Math.max(1, Math.ceil((velocity.length() * dt) / 0.06));
    for (let i = 0; i < slices; i++) {
      feet.copy(centre).addScaledVector(velocity, dt / slices).addScaledVector(UP, -bodyHeight);
      this.body.resolve(feet, velocity, this.yaw, Math.tan(this.pitch), false);
      centre.copy(feet).addScaledVector(UP, bodyHeight);
    }
    // Room for the legs, which the body's own shape leaves out.
    const floor = this.physics.floorBelow(centre.x, centre.y + 0.4, centre.z, 1);
    if (floor === null || centre.y >= floor + config.clear) return;
    centre.y = Math.min(floor + config.clear, centre.y + 2 * dt);
    velocity.y = Math.max(velocity.y, 0);
  }

  private turnBody(dt: number): void {
    const { velocity, under } = this;
    const { pitch, roll } = config;
    const flat = Math.hypot(velocity.x, velocity.z);
    const nose = MathUtils.clamp(Math.atan2(velocity.y, Math.max(flat, 0.9)), -pitch.most, pitch.most);
    this.pitch = MathUtils.damp(this.pitch, MathUtils.lerp(pitch.surface, nose, Math.max(under, MathUtils.smoothstep(-velocity.y, 1, 3))), pitch.rate, dt);
    this.roll = MathUtils.damp(this.roll, MathUtils.clamp(-this.yawRate * roll.perTurn * (0.35 + 0.65 * under), -roll.most, roll.most), roll.rate, dt);
    this.turn.setFromAxisAngle(UP, this.yaw)
      .multiply(this.part.setFromAxisAngle(PITCH, -this.pitch))
      .multiply(this.part.setFromAxisAngle(ROLL, this.roll));
    this.attitude.rotateTowards(this.turn, Math.min(this.attitude.angleTo(this.turn) * (1 - Math.exp(-config.settle * 2 * dt)), 8 * dt));
  }
}

function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
