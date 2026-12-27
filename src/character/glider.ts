import { MathUtils, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../data/climbing';
import { glidingConfig as config } from '../data/gliding';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { limbPoint } from '../world/limb';
import type { LimbIndex } from '../world/limbIndex';

export interface GlideIntent {
  /** Wanted level direction in the world, up to 1 long. */
  x: number;
  z: number;
  diveHeld: boolean;
}

const UP = new Vector3(0, 1, 0);
const PITCH = new Vector3(1, 0, 0);
const ROLL = new Vector3(0, 0, 1);
const PROBE = 0.14;

/**
 * Gliding on the membranes. Lift, drag and gravity push on the velocity it is given;
 * the player only sets the angles, so every metre of height has to be paid for.
 */
export class Glider {
  active = false;
  /** 0 folded, 1 fully open. The air only pushes on what is open. */
  open = 0;
  /** Angle the membranes meet the air at. */
  attack: number = config.attack.rest;
  /** Lean to the right, and how far the tail is over. */
  bank = 0;
  rudder = 0;
  /** 0..1 pitching up to brake, and drawn in to dive. */
  landing = 0;
  dive = 0;
  /** Lift as a multiple of body weight. */
  load = 0;
  yawRate = 0;
  /** Expected seconds until it touches something, up to about a second. */
  contactIn = Infinity;
  /** The way the body should be turned to match the flight. */
  readonly attitude = new Quaternion();

  private readonly along = new Vector3();
  private readonly right = new Vector3();
  private readonly lift = new Vector3();
  private readonly push = new Vector3();
  private readonly to = new Vector3();
  private readonly turn = new Quaternion();
  private readonly here = limbPoint();
  private readonly aim = new Vector3();
  /** A place being flown at, if there is one to help towards. */
  private aiming = false;

  constructor(private readonly physics: PhysicsWorld, private readonly limbs: LimbIndex) {}

  start(attitude: Quaternion): void {
    if (this.active) return;
    this.active = true;
    this.attack = config.attack.rest;
    this.bank = this.rudder = this.landing = this.dive = this.yawRate = 0;
    this.attitude.copy(attitude);
  }

  stop(): void {
    this.active = this.aiming = false;
    this.landing = this.dive = this.bank = this.rudder = this.load = 0;
    this.contactIn = Infinity;
  }

  /** Folding away still takes a moment after stopping. */
  tick(dt: number): void {
    const { seconds, fold } = config.open;
    this.open = MathUtils.clamp(this.open + (this.active ? dt / seconds : -dt / fold), 0, 1);
  }

  /**
   * One step of flight. Changes `velocity` and returns the new heading.
   * @param centre middle of the body.
   * @param heavy gravity with the membranes folded, which hands over as they open.
   * @param vine somewhere else to help towards, such as a vine about to be caught.
   */
  fly(centre: Vector3, velocity: Vector3, yaw: number, intent: GlideIntent, heavy: number, vine: Vector3 | null, dt: number): number {
    const { along, right, lift, push } = this;
    const forward = intent.x * Math.sin(yaw) + intent.z * Math.cos(yaw);
    const side = -intent.x * Math.cos(yaw) + intent.z * Math.sin(yaw);
    this.lookAhead(centre, velocity, dt);
    const speed = velocity.length();
    this.setAngles(forward, side, speed, intent.diveHeld, dt);

    if (speed > 0.01) along.copy(velocity).divideScalar(speed);
    else along.set(Math.sin(yaw), 0, Math.cos(yaw));
    // Right of the flight, then up from it, both square to the air.
    right.set(-Math.cos(yaw), 0, Math.sin(yaw)).addScaledVector(along, -right.dot(along)).normalize();
    lift.crossVectors(right, along);

    const { force, lift: liftMost, drag, dragRise } = config.air;
    const area = MathUtils.smoothstep(this.open, 0, 1) * MathUtils.lerp(1, config.diveArea, this.dive);
    const pressure = force * speed * speed * area;
    const up = pressure * liftMost * Math.sin(2 * this.attack);
    const back = pressure * (drag + dragRise * Math.sin(this.attack) ** 2 + config.tail.drag * Math.abs(this.rudder));
    push.set(0, 0, 0)
      .addScaledVector(lift, up * Math.cos(this.bank))
      .addScaledVector(right, up * Math.sin(this.bank) + pressure * config.tail.side * this.rudder)
      .addScaledVector(along, -back);
    this.load = up / config.gravity;
    this.guide(centre, velocity, speed, side, vine);
    push.y -= MathUtils.lerp(heavy, config.gravity, MathUtils.smoothstep(this.open, 0, 1));
    velocity.addScaledVector(push, dt);
    velocity.clampLength(0, config.topSpeed);

    const flat = Math.hypot(velocity.x, velocity.z);
    const heading = flat > 0.4 ? Math.atan2(velocity.x, velocity.z) : yaw;
    this.yawRate = Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw)) / dt;
    this.turnBody(velocity, flat, heading, dt);
    return heading;
  }

  private setAngles(forward: number, side: number, speed: number, diving: boolean, dt: number): void {
    const { attack, bank, tail } = config;
    this.dive = MathUtils.damp(this.dive, diving ? 1 - this.landing : 0, 6, dt);
    let wanted = forward > 0 ? MathUtils.lerp(attack.rest, attack.forward, forward * MathUtils.smoothstep(speed, attack.settle[0], attack.settle[1])) : MathUtils.lerp(attack.rest, attack.back, -forward);
    wanted = MathUtils.lerp(wanted, attack.dive, this.dive);
    wanted = MathUtils.lerp(wanted, attack.land, this.landing);
    this.attack = ease(this.attack, wanted, attack.rate, attack.fastest, dt);
    this.bank = ease(this.bank, side * bank.most * (1 - this.landing * 0.6), bank.rate, bank.fastest, dt);
    this.rudder = MathUtils.damp(this.rudder, side, tail.rate, dt);
  }

  /** Finds what it is about to touch, and starts to brake for it. */
  private lookAhead(centre: Vector3, velocity: Vector3, dt: number): void {
    const { land } = config;
    const speed = Math.max(velocity.length(), 0.5);
    const reach = speed * 0.9;
    const gap = this.physics.castSphere(centre, this.along.copy(velocity).divideScalar(speed), PROBE, reach);
    this.contactIn = gap === null ? Infinity : gap / speed;
    if (this.aiming) this.contactIn = Math.min(this.contactIn, centre.distanceTo(this.aim) / speed);
    const wanted = 1 - MathUtils.smoothstep(this.contactIn, land.full, land.from);
    this.landing = MathUtils.clamp(wanted > this.landing
      ? Math.min(this.landing + land.lift * dt, wanted) : Math.max(this.landing - land.drop * dt, wanted), 0, 1);
  }

  /** Bends the path a little towards a branch or vine that is already nearly on it. */
  private guide(centre: Vector3, velocity: Vector3, speed: number, side: number, vine: Vector3 | null): void {
    const { gain, vineForce } = config.guide;
    const force = vine ? vineForce : config.guide.force;
    this.aiming = false;
    if (speed < 2) return;
    if (vine) this.to.copy(vine);
    else {
      if (!this.findBranch(centre, velocity, speed, side)) return;
      this.aiming = true;
      this.to.copy(this.aim);
    }
    this.to.sub(centre);
    // Any height on a vine will do, so it is only steered sideways to one.
    if (vine) this.to.y = MathUtils.lerp(velocity.y * Math.max(this.to.length() / speed, 0.12), this.to.y, 0.15);
    const time = Math.max(this.to.length() / speed, 0.12);
    // What is missing if nothing changes, less what the air is about to do anyway.
    this.to.addScaledVector(velocity, -time).multiplyScalar(gain / (time * time));
    this.to.addScaledVector(this.along, -this.to.dot(this.along)).clampLength(0, force * this.open);
    this.push.add(this.to);
  }

  private findBranch(centre: Vector3, velocity: Vector3, speed: number, side: number): boolean {
    const { ahead, angle } = config.guide;
    let best: number = angle;
    const { to, here } = this;
    for (const { branch, exit } of this.limbs.junctions) {
      const middle = branch.samples[branch.samples.length >> 1];
      if (!middle || middle.centre.distanceToSquared(centre) > (ahead + branch.length) ** 2) continue;
      for (let at = exit + 0.6; at < branch.climbEnd - 0.2; at += 0.4) {
        branch.at(at, here);
        to.copy(here.centre).addScaledVector(UP, here.radius + climbingConfig.bodyHeight - 0.06).sub(centre);
        const far = to.length();
        if (far > ahead || far < 0.2 || to.y > 0.1) continue;
        // Where it will be, falling only slightly more than now.
        const off = Math.acos(MathUtils.clamp(to.dot(velocity) / (far * speed), -1, 1));
        if (off >= best) continue;
        const across = this.right.dot(to) / far;
        // Steering away from it is a no.
        if (side * Math.sign(across) < config.guide.against && Math.abs(across) > 0.05) continue;
        best = off;
        this.aim.copy(to).add(centre);
      }
    }
    return best < angle;
  }

  private turnBody(velocity: Vector3, flat: number, heading: number, dt: number): void {
    const nose = Math.atan2(velocity.y, Math.max(flat, 0.8)) + this.attack;
    this.turn.setFromAxisAngle(UP, heading)
      .multiply(turned.setFromAxisAngle(PITCH, -nose))
      .multiply(turned.setFromAxisAngle(ROLL, this.bank));
    const share = 1 - Math.exp(-config.follow * Math.max(this.open, 0.12) * dt);
    this.attitude.rotateTowards(this.turn, Math.min(this.attitude.angleTo(this.turn) * share, config.fastestTurn * dt));
  }
}

const turned = new Quaternion();

/** Eases towards a target, never faster than `fastest`. */
function ease(value: number, target: number, rate: number, fastest: number, dt: number): number {
  return value + MathUtils.clamp((target - value) * rate, -fastest, fastest) * dt;
}
