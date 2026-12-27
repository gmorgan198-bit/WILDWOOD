import { type Bone, MathUtils, Quaternion, Vector3 } from 'three';
import { creatureConfig } from '../../data/creature';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import { type Limb, limbPoint } from '../../world/limb';
import type { LimbIndex } from '../../world/limbIndex';
import type { CharacterView } from '../character';
import { type CreatureRig, turnInWorld } from './creatureRig';

const CLEARANCE = 0.05;
const MAX_LIFT = 0.9;
const TAIL_LENGTH = 0.68;

const { clear: BARK_CLEARANCE, rate: BARK_RATE, fastest: BARK_FASTEST, outward: OUTWARD } = creatureConfig.tailGuard;

/** One tail joint kept off the bark, by turning the bone before it. */
interface Link {
  readonly bone: Bone;
  readonly tip: Bone;
  /** How far the tip is being held aside. Eases in and out, so the tail never flicks. */
  readonly aside: Vector3;
  /** The side it is going round each limb it is touching, so it doesn't change its mind. */
  readonly ways: Map<Limb, Vector3>;
}

/** Lifts the tail over ground, and bends it round trunks and branches, that it would pass through. */
export class TailGuard {
  private readonly base: Bone;
  private readonly joints: Bone[];
  private readonly origin = new Vector3();
  private readonly point = new Vector3();
  /** Where the tail ended up last frame, from its root. */
  private readonly reached = new Vector3();
  private lift = 0;
  private side = 0;

  private readonly links: Link[];
  private readonly wanted = new Vector3();
  private readonly outward = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly turn = new Quaternion();
  private readonly here = limbPoint();
  private readonly away = new Vector3();

  constructor(rig: CreatureRig, private readonly physics: PhysicsWorld, private readonly limbs: LimbIndex) {
    const chain = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5', 'tail6', 'tail7', 'rudderL'].map((name) => rig.bone(name));
    this.links = chain.slice(1).map((tip, i) => ({ bone: chain[i] as Bone, tip, aside: new Vector3(), ways: new Map() }));
    this.base = rig.bone('tail1');
    this.joints = ['tail3', 'tail5', 'tail7', 'rudderL'].map((name) => rig.bone(name));
  }

  update(view: CharacterView, seconds: number): void {
    this.liftOverGround(view, seconds);
    this.bendRoundBark(view, seconds);
  }

  /** Works from the root to the tip, so each joint starts from where the last one ended up. */
  private bendRoundBark(view: CharacterView, seconds: number): void {
    this.base.getWorldPosition(this.origin);
    const near = this.limbs.near(this.origin);
    // The clinging pose already hangs clear of the trunk it is on.
    const { onBranch, headFirst, move } = view.climb;
    const held = onBranch || headFirst || move ? null : view.climb.limb;
    if (held?.rough) held.surface(this.origin, this.from, this.outward);
    else if (held) {
      const { centre, axis } = held.at(held.nearest(this.origin), this.here);
      this.outward.subVectors(this.origin, centre);
      this.outward.addScaledVector(axis, -this.outward.dot(axis)).normalize();
    } else this.pickSide(view, seconds);
    const own = onBranch ? view.climb.limb : null;
    for (const { bone, tip, aside, ways } of this.links) {
      tip.getWorldPosition(this.point);
      this.wanted.set(0, 0, 0);
      for (const limb of near) {
        if (limb !== held && limb !== own) this.pushOut(limb, ways);
      }
      // Backed against a trunk it would fold up too, so it goes round one side.
      if (!held && view.climb.phase !== 'off') this.wanted.addScaledVector(this.outward, this.wanted.length() * OUTWARD);
      if (own) this.pushOut(own, ways);
      // Hanging onto a branch it would fold up, so it lies along it, away from the trunk.
      if (held?.rough) this.pushOut(held, ways);
      else if (held && this.wanted.lengthSq() > 0) {
        this.wanted.addScaledVector(this.outward, this.wanted.length() * OUTWARD);
        this.pushOut(held, ways);
      }
      this.wanted.sub(aside).multiplyScalar(1 - Math.exp(-BARK_RATE * seconds));
      aside.add(this.wanted.clampLength(0, BARK_FASTEST * seconds));
      if (aside.lengthSq() < 1e-7) continue;
      bone.getWorldPosition(this.from);
      this.to.copy(this.point).add(aside).sub(this.from).normalize();
      this.from.subVectors(this.point, this.from).normalize();
      turnInWorld(bone, this.turn.setFromUnitVectors(this.from, this.to));
      bone.updateMatrixWorld(true);
    }
    (this.links[this.links.length - 1] as Link).tip.getWorldPosition(this.reached).sub(this.origin);
  }

  /** The side of the body the tail was last seen on, changing over only once it is well across. */
  private pickSide(view: CharacterView, seconds: number): void {
    this.from.set(1, 0, 0).applyQuaternion(view.attitude);
    const across = this.reached.dot(this.from);
    if (Math.abs(across) > 0.06 || this.side === 0) this.side = MathUtils.damp(this.side, across < 0 ? -1 : 1, 12, seconds);
    this.outward.copy(this.from).multiplyScalar(this.side < 0 ? -1 : 1);
    // Upright against a trunk, clear is out from the back instead.
    const upright = MathUtils.smoothstep(this.from.set(0, 0, 1).applyQuaternion(view.attitude).y, 0.4, 0.9);
    this.outward.lerp(this.from.set(0, 1, 0).applyQuaternion(view.attitude), upright).normalize();
  }

  /** Adds what it takes to bring `point` clear of a limb, always round the same side. */
  private pushOut(limb: Limb, ways: Map<Limb, Vector3>): void {
    if (limb.rough) {
      const short = BARK_CLEARANCE - limb.surface(this.from.copy(this.point).add(this.wanted), this.to, this.away);
      if (short > 0) this.wanted.addScaledVector(this.away, short);
      return;
    }
    const { centre, axis, radius } = limb.at(limb.nearest(this.point), this.here);
    const reach = radius + BARK_CLEARANCE;
    const out = this.to.copy(this.point).add(this.wanted).sub(centre);
    // Beyond the end of a limb there is nothing to bend round.
    if (out.length() >= reach) {
      ways.delete(limb);
      return;
    }
    out.addScaledVector(axis, -out.dot(axis));
    const gap = out.length();
    out.divideScalar(Math.max(gap, 1e-4));
    const way = ways.get(limb);
    if (!way) ways.set(limb, out.clone());
    // Swung past the middle: still go back the way it came.
    else if (out.dot(way) < 0) {
      this.wanted.addScaledVector(way, reach + gap * -out.dot(way));
      return;
    } else way.lerp(out, 0.2).normalize();
    this.wanted.addScaledVector(out, reach - gap);
  }

  private liftOverGround(view: CharacterView, seconds: number): void {
    this.base.getWorldPosition(this.origin);
    if (view.climb.phase !== 'off') return this.hang(view, seconds);
    let needed = 0;
    for (const joint of this.joints) {
      joint.getWorldPosition(this.point);
      // In flight a branch overhead is not something to lift the tail over.
      const ground = view.grounded
        ? this.physics.heightBelow(this.point.x, view.position.y + 0.5, this.point.z, 1.6)
        : this.physics.floorBelow(this.point.x, view.position.y + 0.5, this.point.z, 1.6);
      if (ground === null) continue;
      const short = ground + CLEARANCE - this.point.y;
      if (short > 0) needed = Math.max(needed, short / Math.max(this.point.distanceTo(this.origin), 0.1));
    }
    this.raise(Math.min(needed * 1.15, MAX_LIFT), seconds);
  }

  /** Low on a trunk the tail hangs into the ground, so it swings out over it. */
  private hang(view: CharacterView, seconds: number): void {
    // Only matters once the body is upright against the trunk.
    const upright = MathUtils.clamp(this.point.set(0, 0, 1).applyQuaternion(view.attitude).y, 0, 1);
    const floor = this.physics.floorBelow(this.origin.x, view.position.y + 0.3, this.origin.z, 1.6);
    let target = 0;
    if (floor !== null) {
      const clear = this.origin.y - floor - CLEARANCE;
      if (clear < TAIL_LENGTH) target = Math.acos(MathUtils.clamp(clear / TAIL_LENGTH, 0, 1)) * upright;
    }
    this.raise(target, seconds);
  }

  /** Rises quickly, settles slowly. */
  private raise(target: number, seconds: number): void {
    this.lift = MathUtils.damp(this.lift, target, target > this.lift ? 28 : 7, seconds);
    if (this.lift < 0.001) return;
    this.base.rotateX(this.lift);
    this.base.updateMatrixWorld(true);
  }
}
