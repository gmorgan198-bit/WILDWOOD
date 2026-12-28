import { type Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { climbingConfig } from '../../data/climbing';
import { creatureConfig } from '../../data/creature';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { Limb } from '../../world/limb';
import type { CharacterView } from '../character';
import { pose } from '../treeMove';
import type { ClipBlender } from './clipBlender';
import type { CreatureRig } from './creatureRig';
import { TwoBoneSolver } from './twoBoneSolver';

const { grip: config, steps, bounds } = creatureConfig.climb;
const { branch } = creatureConfig;
const BODY_HEIGHT = climbingConfig.bodyHeight;
/** Height of a holding paw's joint above the bark. */
const PAD_HEIGHT = 0.02;
/** On rock, a change of place in one frame greater than this is eased. */
const JUMP = 0.012;
/** And how quickly a sole turns to lie on it. */
const SOLE_RATE = 14;
/** How closely a paw between holds follows rough rock. */
const PAW_RATE = 26;
const PAW_FASTEST = 3;

interface Paw {
  readonly upper: Bone;
  readonly lower: Bone;
  readonly end: Bone;
  readonly pad: Bone;
  readonly hind: boolean;
  readonly side: 0 | 1;
  holding: boolean;
  /** Seconds into a small step taken at rest, or negative. */
  stepping: number;
  /** Where the claws are hooked in, in the world. */
  readonly hold: Vector3;
  /** Difference between where the paw is and where the clip wants it. Fades to nothing. */
  readonly behind: Vector3;
  /** Where the paw was drawn last frame. */
  readonly drawn: Vector3;
  /** Where it really got to, if that was out of reach. */
  readonly reached: Vector3;
  /** How far short of its hold the limb fell last frame. */
  short: number;
  /** Which step of a planned move it is on, and where that step began. */
  step: number;
  readonly from: Vector3;
  /** Let go early in a planned move, because the body has moved out of reach. */
  freed: boolean;
  /** From the clip's place for the paw to the rock it is sent to, last frame. Only kept on rock. */
  readonly fitted: Vector3;
  /** The way the rock under it faces, eased. */
  readonly facing: Vector3;
  /** From the clip's place for the paw to where it was last drawn. */
  readonly eased: Vector3;
  /** Where it was in the last frame before taking hold. */
  readonly before: Vector3;
}

/**
 * Hooks the paws into the bark. While a paw holds, it stays on one spot in the world
 * however the body moves; between holds it follows the clip, wrapped round the limb.
 */
export class GripPlacement {
  private readonly paws: Paw[];
  private readonly solver = new TwoBoneSolver();
  private strength = 0;
  private limb: Limb | null = null;
  /** The limb it was on before, while paws may still be there. */
  private previous: Limb | null = null;
  private moving: unknown = null;
  private seconds = 0;

  private readonly pad = new Vector3();
  private readonly wanted = new Vector3();
  private readonly bark = new Vector3();
  private readonly out = new Vector3();
  private readonly bodyOut = new Vector3();
  private readonly wrist = new Vector3();
  private readonly bodyTurn = new Quaternion();
  private readonly wrap = new Quaternion();
  private readonly pawTurn = new Quaternion();

  constructor(rig: CreatureRig, private readonly physics: PhysicsWorld) {
    const paw = (side: 0 | 1, hind: boolean, names: readonly [string, string, string, string]): Paw => {
      const [upper, lower, end, pad] = names.map((name) => rig.bone(name + (side === 0 ? 'L' : 'R'))) as [Bone, Bone, Bone, Bone];
      return { upper, lower, end, pad, hind, side, holding: false, stepping: -1, hold: new Vector3(), behind: new Vector3(), drawn: new Vector3(), reached: new Vector3(), short: 0, step: -1, from: new Vector3(), freed: false, fitted: new Vector3(), facing: new Vector3(), eased: new Vector3(), before: new Vector3() };
    };
    this.paws = ([0, 1] as const).flatMap((side) => [
      paw(side, false, ['upperArm', 'foreArm', 'hand', 'fingers']),
      paw(side, true, ['thigh', 'shin', 'foot', 'toes']),
    ]);
  }

  /** How far each holding paw is drawn from its hold, for tests. */
  get slip(): number[] {
    return this.paws.map((paw) => {
      if (!paw.holding) return 0;
      paw.pad.getWorldPosition(this.pad);
      return this.pad.distanceTo(paw.hold);
    });
  }

  get holds(): number {
    return this.paws.filter((paw) => paw.holding).length;
  }

  update(body: Object3D, view: CharacterView, clips: ClipBlender, seconds: number): void {
    const { climb } = view;
    this.seconds = seconds;
    const waking = this.limb === null;
    if (climb.limb && climb.limb !== this.limb) {
      this.previous = this.limb;
      this.limb = climb.limb;
    }
    if (climb.phase === 'hold') this.previous = null;
    const on = climb.phase !== 'off';
    this.strength = on ? MathUtils.damp(this.strength, 1, 20, seconds) : MathUtils.damp(this.strength, 0, 16, seconds);
    if (!this.limb || this.strength < 0.01) {
      this.strength = 0;
      this.limb = this.previous = null;
      for (const paw of this.paws) paw.pad.getWorldPosition(paw.before);
      return;
    }
    // The ground under the paws was uneven rock too, so they go on from just where they were.
    if (waking && this.limb.rough) this.strength = 1;
    body.getWorldQuaternion(this.bodyTurn);
    this.bodyOut.set(0, 1, 0).applyQuaternion(this.bodyTurn);
    if (climb.move !== this.moving) {
      this.moving = climb.move;
      for (const paw of this.paws) {
        paw.step = -1;
        paw.freed = false;
        paw.behind.set(0, 0, 0);
      }
    }
    for (const paw of this.paws) {
      if (waking) {
        paw.pad.getWorldPosition(paw.drawn);
        paw.holding = false;
        paw.behind.set(0, 0, 0);
        paw.fitted.set(0, 0, 0);
        paw.eased.subVectors(paw.before, paw.drawn);
        paw.facing.copy(this.bodyOut);
      }
      if (climb.move && climb.move.kind !== 'dropOff') this.stepAhead(paw, view, seconds);
      else this.place(paw, body, view, clips, seconds);
    }
  }

  private place(paw: Paw, body: Object3D, view: CharacterView, clips: ClipBlender, seconds: number): void {
    const { climb } = view;
    const limb = this.limb as Limb;
    paw.pad.getWorldPosition(this.pad);
    // The clip is written for flat bark: keep its height, but above the round limb.
    const lift = Math.max(body.worldToLocal(this.wanted.copy(this.pad)).y - PAD_HEIGHT, 0);
    const gap = limb.surface(this.pad, this.bark, this.out);
    const reaching = climb.phase === 'grab' || climb.phase === 'dismount' || climb.phase === 'off' || climb.phase === 'move';
    // Coming on or off, paws are only kept out of the bark, not pulled onto it.
    const height = reaching ? Math.max(gap, PAD_HEIGHT) : lift + PAD_HEIGHT;
    this.wanted.copy(this.bark).addScaledVector(this.out, height);
    if (reaching && !paw.holding) this.clearFloor(view);
    if (reaching && this.previous) this.keepOut(this.previous, this.wanted);

    const hold = this.shouldHold(paw, view, clips, seconds);
    if (limb.rough) this.easeOver(paw, hold);
    if (hold && !paw.holding) {
      if (limb.rough) this.point.copy(this.pad).add(paw.eased);
      else this.point.copy(this.wanted).add(paw.behind);
      limb.surface(this.point, this.bark, this.out);
      paw.hold.copy(this.bark).addScaledVector(this.out, PAD_HEIGHT);
      // The last of the gap closes smoothly rather than in one frame.
      paw.behind.subVectors(this.point, paw.hold);
    } else if (!hold && paw.holding) {
      paw.behind.subVectors(paw.drawn, this.wanted);
    }
    paw.holding = hold;
    if (hold) this.wanted.copy(paw.hold);
    paw.behind.multiplyScalar(Math.exp(-(hold ? 30 : config.settle) * seconds));
    this.wanted.add(paw.behind);
    if (limb.rough) {
      if (!hold) this.keepOut(limb, this.wanted);
      this.point.subVectors(this.wanted, this.pad);
      if (hold) paw.eased.copy(this.point);
      else paw.eased.add(this.point.sub(paw.eased).multiplyScalar(1 - Math.exp(-PAW_RATE * seconds)).clampLength(0, PAW_FASTEST * seconds));
      this.wanted.addVectors(this.pad, paw.eased);
    }
    if (paw.stepping >= 0) {
      this.wanted.addScaledVector(this.out, Math.sin(Math.PI * Math.min(paw.stepping / config.stepSeconds, 1)) * config.stepLift);
    }
    this.draw(paw, limb, climb.phase === 'off' ? 0 : 1);
  }

  /** In a crease the nearest rock changes all at once, from a ledge to the face over it. The paw takes a moment over it. */
  private easeOver(paw: Paw, hold: boolean): void {
    this.point.subVectors(this.wanted, this.pad);
    const jump = this.point.distanceTo(paw.fitted);
    if (jump > JUMP && !hold && !paw.holding) paw.behind.add(paw.fitted).sub(this.point);
    paw.fitted.copy(this.point);
  }

  /** Bends the leg to put the paw at `wanted`, with the sole on the bark. */
  private draw(paw: Paw, limb: Limb, wrapping: number): void {
    paw.drawn.copy(this.wanted);
    this.wanted.lerpVectors(this.pad, this.wanted, this.strength);

    // Lay the sole along the bark where the paw is, not along the body.
    limb.surface(this.wanted, this.bark, this.out);
    const near = 1 - MathUtils.smoothstep(this.wanted.distanceTo(this.bark), 0.05, 0.16);
    if (limb.rough) this.out.copy(paw.facing.lerp(this.out, 1 - Math.exp(-SOLE_RATE * this.seconds)).normalize());
    this.wrap.setFromUnitVectors(this.bodyOut, this.out);
    this.wrap.slerp(IDENTITY, 1 - this.strength * near * wrapping);
    paw.end.getWorldPosition(this.wrist).sub(this.pad).applyQuaternion(this.wrap).add(this.wanted);
    paw.end.getWorldQuaternion(this.pawTurn).premultiply(this.wrap);
    this.solver.solve(paw.upper, paw.lower, paw.end, this.wrist, this.pawTurn);
    paw.short = paw.pad.getWorldPosition(paw.reached).distanceTo(this.wanted);
  }

  /**
   * In a planned move each paw keeps its old hold until its turn comes, then goes in
   * one arc to where the body is going to need it.
   */
  private stepAhead(paw: Paw, { climb }: CharacterView, seconds: number): void {
    const { move, progress, narrow } = climb;
    if (!move || move.kind === 'dropOff') return;
    paw.stepping = -1;
    const plan = branch.steps[move.kind === 'settle' && move.seconds > branch.scrambleOver ? 'scramble' : move.kind];
    const list = paw.hind ? plan.hind : plan.fore;
    const lag = paw.side * plan.lag[paw.hind ? 1 : 0];
    let step = paw.step;
    while (step + 1 < list.length && progress >= (list[step + 1] as readonly number[])[0]! + lag) step++;
    if (step !== paw.step) {
      paw.step = step;
      paw.freed = false;
      paw.behind.set(0, 0, 0);
      paw.from.copy(paw.short > config.freedAt ? paw.reached : paw.drawn);
    }
    if (paw.holding && paw.short > config.freedAt) {
      paw.holding = false;
      paw.freed = true;
      paw.behind.copy(paw.reached).sub(paw.pad.getWorldPosition(this.pad));
    }
    const now = list[step];
    let limb = this.previous ?? move.limb;
    if (paw.freed) {
      paw.behind.multiplyScalar(Math.exp(-config.settle * seconds));
      this.wanted.copy(paw.pad.getWorldPosition(this.pad)).add(paw.behind);
    } else if (!now) this.wanted.copy(paw.holding ? paw.hold : paw.pad.getWorldPosition(this.pad));
    else {
      const [start, end, at] = now;
      const u = MathUtils.clamp((progress - start - lag) / (end - start), 0, 1);
      move.at(at, this.frame);
      const { fore, hind, narrow: pinch } = branch.stand;
      const clinging = move.kind === 'flip' || move.kind === 'reachUnder' || move.kind === 'swingUnder' || (move.kind === 'swingUp' && at < 1);
      const [out, ahead] = clinging ? (paw.hind ? branch.cling.hind : branch.cling.fore) : paw.hind ? hind : fore;
      const side = paw.side === 0 ? 1 : -1;
      paw.hold.set(side * (out - (clinging ? 0 : pinch * narrow)), -BODY_HEIGHT, ahead)
        .applyQuaternion(this.frame.attitude).add(this.frame.centre);
      move.limb.surface(paw.hold, this.bark, this.out);
      paw.hold.copy(this.bark).addScaledVector(this.out, PAD_HEIGHT);
      this.wanted.lerpVectors(paw.from, paw.hold, MathUtils.smootherstep(u, 0, 1))
        .addScaledVector(this.bodyOut, Math.sin(Math.PI * u) ** 2 * plan.lift);
      paw.holding = u >= 1 && (paw.holding || paw.short < config.freedAt * 0.7);
      if (u > 0.5) limb = move.limb;
    }
    this.keepOut(move.limb, this.wanted);
    if (this.previous) this.keepOut(this.previous, this.wanted);
    paw.pad.getWorldPosition(this.pad);
    this.draw(paw, limb, 1);
  }

  private keepOut(limb: Limb, point: Vector3): void {
    const gap = limb.surface(point, this.bark, this.out);
    if (gap < PAD_HEIGHT) point.addScaledVector(this.out, PAD_HEIGHT - gap);
  }

  private readonly frame = pose();
  private readonly point = new Vector3();

  private clearFloor(view: CharacterView): void {
    const { x, z } = this.wanted;
    const floor = this.physics.floorBelow(x, view.position.y + 0.4, z, 1.2);
    if (floor !== null) this.wanted.y = Math.max(this.wanted.y, floor + PAD_HEIGHT);
  }

  /** On a branch paws keep the time of the gait. */
  private holdsInStride(paw: Paw, clips: ClipBlender): boolean {
    const gait = clips.branchGait;
    if (!gait) return false;
    const { duty, hind, fore } = branch.gaits[gait];
    return wrap(clips.stride - ((paw.hind ? hind : fore)[paw.side] ?? 0)) < duty;
  }

  private shouldHold(paw: Paw, { climb }: CharacterView, clips: ClipBlender, seconds: number): boolean {
    const stretched = paw.holding && (paw.hold.distanceTo(this.wanted) > config.stretch || paw.short > config.short);
    switch (climb.phase) {
      case 'off': return false;
      case 'grab': return climb.progress > (paw.hind ? config.grabHind : config.grabFore);
      case 'dismount': return !paw.hind && paw.holding && climb.progress < config.stepOff;
      case 'windUp':
        if (climb.onBranch && climb.forward > 0) return paw.hind && paw.holding && !stretched;
        return paw.hind || climb.progress < 0.5;
      case 'move': return paw.holding && climb.progress < (paw.hind ? branch.dropOff.hind : branch.dropOff.fore);
    }
    if (climb.forward === 0 && climb.left === 0) return this.rest(paw, seconds);
    paw.stepping = -1;
    if (stretched) return false;
    if (climb.onBranch) return this.holdsInStride(paw, clips);
    const gait = clips.scrambling > 0.5 ? bounds : steps;
    const starts = paw.hind ? gait.hind : gait.fore;
    const duty = climb.headFirst && gait === steps ? branch.descend.duty : gait.duty;
    return wrap(clips.climbStride - (starts[paw.side] ?? 0)) < duty;
  }

  /** At rest every paw holds. One left badly placed is moved, one at a time. */
  private rest(paw: Paw, seconds: number): boolean {
    if (paw.stepping >= 0) {
      paw.stepping += seconds;
      if (paw.stepping < config.stepSeconds) return false;
      paw.stepping = -1;
      return true;
    }
    if (!paw.holding) {
      // Caught in mid-air by the stop: finish the step.
      return paw.behind.length() < 0.02 && this.wanted.distanceTo(this.bark) < PAD_HEIGHT + 0.02;
    }
    const others = this.paws.every((other) => other === paw || (other.holding && other.stepping < 0));
    if (others && paw.hold.distanceTo(this.wanted) > config.restless) {
      paw.stepping = 0;
      return false;
    }
    return true;
  }
}

const IDENTITY = new Quaternion();

const wrap = (phase: number): number => ((phase % 1) + 1) % 1;
