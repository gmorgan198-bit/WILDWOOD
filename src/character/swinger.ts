import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../data/climbing';
import { swingingConfig as config } from '../data/swinging';
import type { Vine } from '../world/vine';
import type { BodyCollider } from './bodyCollider';

export interface SwingIntent {
  x: number;
  z: number;
  jumpPressed: boolean;
  upHeld: boolean;
  downHeld: boolean;
}

const UP = new Vector3(0, 1, 0);

/** Wrapped to between -pi and pi. */
const angle = (value: number): number => MathUtils.euclideanModulo(value + Math.PI, Math.PI * 2) - Math.PI;

/**
 * Swinging on a vine: a weight on a rope of changing length. Speed along the swing is
 * never touched by the rope itself, so what comes in goes out again.
 */
export class Swinger {
  vine: Vine | null = null;
  readonly centre = new Vector3();
  readonly velocity = new Vector3();
  readonly attitude = new Quaternion();
  facing = 0;
  /** Rope between the top and the middle of the body. */
  rope = 0;
  /** The vine it is going for, and seconds until it is there. */
  coming: Vine | null = null;
  arrivesIn = Infinity;
  private released: Vine | null = null;
  private sinceReleased = 9;
  /** Speed at which the vine is running through the paws. */
  private slip = 0;
  private winch = 0;
  private slack = false;
  private pulledBack = 0;
  /** Seconds since taking hold, for easing into the hang. */
  private held = 0;
  private readonly near = new Vector3();
  private readonly out = new Vector3();
  private readonly push = new Vector3();
  private readonly right = new Vector3();
  private readonly back = new Vector3();
  private readonly feet = new Vector3();
  private readonly basis = new Matrix4();
  private readonly wanted = new Quaternion();

  constructor(readonly vines: readonly Vine[], private readonly body: BodyCollider) {}

  get active(): boolean {
    return this.vine !== null;
  }

  /** Distance from the top of the vine to the paws. */
  get hands(): number {
    return this.rope - config.hands;
  }

  /** Speed the way it is facing, which times the kick. */
  get forwardSpeed(): number {
    return this.velocity.x * Math.sin(this.facing) + this.velocity.z * Math.cos(this.facing);
  }

  /** The nearest place on the vine it is going for. */
  readonly target = new Vector3();

  /** 0..1 as the paws go out for it. */
  get stretch(): number {
    return this.coming ? 1 - MathUtils.smoothstep(this.arrivesIn, 0.05, config.stretch) : 0;
  }

  tick(dt: number): void {
    this.sinceReleased += dt;
  }

  forget(): void {
    this.coming = null;
    this.arrivesIn = Infinity;
  }

  /** Goes for a vine it is flying at, and takes hold when the time comes. True once held. */
  look(centre: Vector3, velocity: Vector3, attitude: Quaternion, yaw: number, x: number, z: number): boolean {
    if (this.released && this.sinceReleased > config.pause
      && Math.hypot(this.released.anchor.x - centre.x, this.released.anchor.z - centre.z) > config.leave) this.released = null;
    const vine = this.coming = this.search(centre, velocity, x, z);
    this.arrivesIn = Infinity;
    if (!vine) return false;
    const gap = this.placeOn(vine, centre);
    const closing = this.near.sub(centre).dot(velocity) / Math.max(gap, 0.01);
    if (closing > 0.1) this.arrivesIn = gap / closing;
    // Waits for the closest moment, unless it is already close.
    if (gap > config.reach || (closing > 0 && gap > 0.22)) return false;
    this.catch(vine, centre, velocity, attitude, yaw);
    return true;
  }

  /** Turns a jump a little towards the vine. Keeps its speed. */
  steer(centre: Vector3, velocity: Vector3, dt: number): void {
    const flat = Math.hypot(velocity.x, velocity.z);
    if (!this.coming || flat < 0.5) return;
    const heading = Math.atan2(velocity.x, velocity.z);
    const off = angle(Math.atan2(this.target.x - centre.x, this.target.z - centre.z) - heading);
    if (Math.abs(off) > 1.2) return;
    const turned = heading + MathUtils.clamp(off * 6, -config.seek.turn, config.seek.turn) * dt;
    velocity.x = Math.sin(turned) * flat;
    velocity.z = Math.cos(turned) * flat;
  }

  private search(centre: Vector3, velocity: Vector3, x: number, z: number): Vine | null {
    const { seconds, miss, away } = config.seek;
    let best: Vine | null = null;
    let nearest = Infinity;
    const flat = Math.hypot(velocity.x, velocity.z);
    for (const vine of this.vines) {
      if (vine === this.released) continue;
      // Where the vine is, which is not under its top while it still swings.
      vine.nearest(centre, this.near);
      const [dx, dz] = [this.near.x - centre.x, this.near.z - centre.z];
      const far = Math.hypot(dx, dz);
      const steering = Math.hypot(x, z) > 0.3 ? Math.abs(angle(Math.atan2(x, z) - Math.atan2(dx, dz))) : 0;
      if (far > config.reach && steering > away) continue;
      const time = flat > 0.3 ? MathUtils.clamp((dx * velocity.x + dz * velocity.z) / (flat * flat), 0, seconds) : 0;
      // One going by behind only counts within reach.
      if (time === 0 && far > config.reach) continue;
      // A glide levels out, so it won't sink as fast as it is now.
      this.out.copy(centre).addScaledVector(velocity, time);
      this.out.y -= velocity.y * time * 0.5;
      const gap = this.placeOn(vine, this.out);
      // The one already chosen is kept unless another is clearly better.
      const score = gap + time - (vine === this.coming ? 0.3 : 0);
      if (gap > miss || score >= nearest) continue;
      best = vine;
      nearest = score;
    }
    return best;
  }

  /** The nearest place on a vine where the paws could hold with the body at `centre`. */
  private placeOn(vine: Vine, centre: Vector3): number {
    const along = vine.nearest(centre, this.near);
    const [least, most] = [config.fromTop + config.hands, vine.length - config.fromEnd + config.hands];
    if (along < least) this.near.copy(vine.anchor).addScaledVector(UP, -least);
    const gap = this.near.distanceTo(centre);
    this.target.copy(this.near);
    return centre.distanceTo(vine.anchor) > most ? Infinity : gap;
  }

  private catch(vine: Vine, centre: Vector3, velocity: Vector3, attitude: Quaternion, yaw: number): void {
    this.vine = vine;
    this.forget();
    this.centre.copy(centre);
    this.velocity.copy(velocity);
    this.attitude.copy(attitude);
    this.facing = Math.hypot(velocity.x, velocity.z) > 0.6 ? Math.atan2(velocity.x, velocity.z) : yaw;
    this.out.subVectors(centre, vine.anchor);
    this.rope = this.out.length();
    const outwards = velocity.dot(this.out.divideScalar(this.rope));
    this.slip = Math.max(outwards, 0);
    this.slack = outwards < 0;
    this.winch = this.pulledBack = this.held = 0;
  }

  /** One step. Returns true when it lets go. */
  step(intent: SwingIntent, dt: number): boolean {
    const { vine } = this;
    if (!vine) return false;
    if (intent.jumpPressed) {
      this.release();
      return true;
    }
    const { up, down, rate } = config.climb;
    let wanted = intent.upHeld ? -up : intent.downHeld ? down : 0;
    const [least, most] = [config.fromTop + config.hands, vine.length - config.fromEnd + config.hands];
    wanted = MathUtils.clamp(wanted, -Math.max(this.rope - least, 0) * 4, Math.max(most - this.rope, 0) * 4);
    this.winch = MathUtils.damp(this.winch, wanted, rate, dt);
    const h = dt / config.substeps;
    for (let i = 0; i < config.substeps; i++) this.swing(vine, intent, most, h);
    this.keepClear();
    this.turnBody(vine, intent, dt);
    const straight = Math.min(this.hands + config.past, vine.length);
    this.near.copy(this.centre).sub(vine.anchor).setLength(straight).add(vine.anchor);
    vine.hold(this.near, straight);
    return false;
  }

  private swing(vine: Vine, intent: SwingIntent, most: number, h: number): void {
    const { velocity, centre, push, out } = this;
    out.subVectors(centre, vine.anchor);
    // How far out it will swing with the speed it has. Slowing down is always allowed.
    const height = 1 + out.y / out.length() + velocity.lengthSq() / (2 * config.gravity * out.length());
    const swingsTo = Math.acos(MathUtils.clamp(1 - height, -1, 1));
    const { force, fadeFrom, fadeTo } = config.pump;
    const faster = velocity.x * intent.x + velocity.z * intent.z > 0;
    const help = force * (faster ? 1 - MathUtils.smoothstep(swingsTo, fadeFrom, fadeTo) : 1);
    push.set(intent.x * help, -config.gravity, intent.z * help);
    push.addScaledVector(velocity, -(config.drag.still + config.drag.perSpeed * velocity.length()));
    velocity.addScaledVector(push, h);
    const { above, rate } = config.burn;
    const speed = velocity.length();
    if (speed > above) velocity.multiplyScalar(MathUtils.lerp(above / speed, 1, Math.exp(-rate * h)));
    centre.addScaledVector(velocity, h);

    out.subVectors(centre, vine.anchor);
    const reach = out.length();
    out.divideScalar(reach);
    let radial = velocity.dot(out);
    if (this.slack) {
      this.rope = Math.max(this.rope, config.fromTop + config.hands);
      if (reach < this.rope) return;
      // Comes taut: whatever is still going outwards runs through the paws.
      this.slack = false;
      this.slip = Math.max(radial, 0);
    } else if (reach < this.rope - 0.02 && radial < -0.3) {
      this.slack = true;
      return;
    }
    this.slip *= Math.exp(-h / config.slip);
    // The end of the vine is as far as it runs.
    this.slip = Math.min(this.slip, Math.max(most - this.rope, 0) * 25);
    const going = this.slip + this.winch;
    this.rope += going * h;
    velocity.addScaledVector(out, -radial);
    // Pulling in speeds the swing up and letting out slows it, as for a skater's arms.
    velocity.multiplyScalar(reach / this.rope);
    radial = going;
    velocity.addScaledVector(out, radial);
    centre.copy(vine.anchor).addScaledVector(out, this.rope);
  }

  private keepClear(): void {
    const { bodyHeight } = climbingConfig;
    this.feet.copy(this.centre).addScaledVector(UP, -bodyHeight);
    this.body.resolve(this.feet, this.velocity, this.facing, 0, false, 0);
    this.centre.copy(this.feet).addScaledVector(UP, bodyHeight);
  }

  /** Belly to the vine, head up it, turning slowly to face the stick. */
  private turnBody(vine: Vine, intent: SwingIntent, dt: number): void {
    const push = Math.hypot(intent.x, intent.z);
    if (push > 0.3) {
      const off = angle(Math.atan2(intent.x, intent.z) - this.facing);
      // Pulling back is part of swinging. Only keeping it up turns round.
      const behind = Math.abs(off) > 2;
      this.pulledBack = behind ? this.pulledBack + dt : 0;
      if (!behind || this.pulledBack > config.turn.behind) {
        this.facing += MathUtils.clamp(off * 3, -config.turn.rate, config.turn.rate) * dt;
      }
    } else this.pulledBack = 0;
    this.held += dt;
    const { out, back, right } = this;
    out.subVectors(vine.anchor, this.centre).normalize();
    back.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    back.addScaledVector(out, -back.dot(out)).normalize();
    right.crossVectors(back, out);
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(right, back, out));
    const share = 1 - Math.exp(-config.follow * Math.min(0.15 + this.held / 0.2, 1) * dt);
    this.attitude.rotateTowards(this.wanted, Math.min(this.attitude.angleTo(this.wanted) * share, config.fastestTurn * dt));
  }

  private release(): void {
    this.vine?.letGo();
    this.released = this.vine;
    this.sinceReleased = 0;
    this.vine = null;
  }
}
