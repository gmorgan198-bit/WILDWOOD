import { type Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { creatureConfig } from '../../data/creature';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { Limb } from '../../world/limb';
import type { CharacterView } from '../character';
import type { ClipBlender } from './clipBlender';
import type { CreatureRig } from './creatureRig';
import { TwoBoneSolver } from './twoBoneSolver';

const { grip: config, steps, bounds } = creatureConfig.climb;
/** Height of a holding paw's joint above the bark. */
const PAD_HEIGHT = 0.02;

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
  /** How far short of its hold the limb fell last frame. */
  short: number;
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
      return { upper, lower, end, pad, hind, side, holding: false, stepping: -1, hold: new Vector3(), behind: new Vector3(), drawn: new Vector3(), short: 0 };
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
    if (climb.limb) this.limb = climb.limb;
    const on = climb.phase !== 'off';
    this.strength = on ? MathUtils.damp(this.strength, 1, 20, seconds) : MathUtils.damp(this.strength, 0, 16, seconds);
    if (!this.limb || this.strength < 0.01) {
      this.strength = 0;
      this.limb = null;
      return;
    }
    body.getWorldQuaternion(this.bodyTurn);
    this.bodyOut.set(0, 1, 0).applyQuaternion(this.bodyTurn);
    for (const paw of this.paws) this.place(paw, body, view, clips, seconds);
  }

  private place(paw: Paw, body: Object3D, view: CharacterView, clips: ClipBlender, seconds: number): void {
    const { climb } = view;
    const limb = this.limb as Limb;
    paw.pad.getWorldPosition(this.pad);
    // The clip is written for flat bark: keep its height, but above the round limb.
    const lift = Math.max(body.worldToLocal(this.wanted.copy(this.pad)).y - PAD_HEIGHT, 0);
    const gap = limb.surface(this.pad, this.bark, this.out);
    const reaching = climb.phase === 'grab' || climb.phase === 'dismount' || climb.phase === 'off';
    // Coming on or off, paws are only kept out of the bark, not pulled onto it.
    const height = reaching ? Math.max(gap, PAD_HEIGHT) : lift + PAD_HEIGHT;
    this.wanted.copy(this.bark).addScaledVector(this.out, height);
    if (reaching && !paw.holding) this.clearFloor(view);

    const hold = this.shouldHold(paw, view, clips, seconds);
    if (hold && !paw.holding) {
      this.point.copy(this.wanted).add(paw.behind);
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
    if (paw.stepping >= 0) {
      this.wanted.addScaledVector(this.out, Math.sin(Math.PI * Math.min(paw.stepping / config.stepSeconds, 1)) * config.stepLift);
    }
    paw.drawn.copy(this.wanted);
    this.wanted.lerpVectors(this.pad, this.wanted, this.strength);

    // Lay the sole along the bark where the paw is, not along the body.
    limb.surface(this.wanted, this.bark, this.out);
    const near = 1 - MathUtils.smoothstep(this.wanted.distanceTo(this.bark), 0.05, 0.16);
    this.wrap.setFromUnitVectors(this.bodyOut, this.out);
    this.wrap.slerp(IDENTITY, 1 - this.strength * near * (climb.phase === 'off' ? 0 : 1));
    paw.end.getWorldPosition(this.wrist).sub(this.pad).applyQuaternion(this.wrap).add(this.wanted);
    paw.end.getWorldQuaternion(this.pawTurn).premultiply(this.wrap);
    this.solver.solve(paw.upper, paw.lower, paw.end, this.wrist, this.pawTurn);
    paw.short = paw.pad.getWorldPosition(this.pad).distanceTo(this.wanted);
  }

  private readonly point = new Vector3();

  private clearFloor(view: CharacterView): void {
    const { x, z } = this.wanted;
    const floor = this.physics.floorBelow(x, view.position.y + 0.4, z, 1.2);
    if (floor !== null) this.wanted.y = Math.max(this.wanted.y, floor + PAD_HEIGHT);
  }

  private shouldHold(paw: Paw, { climb }: CharacterView, clips: ClipBlender, seconds: number): boolean {
    const stretched = paw.holding && (paw.hold.distanceTo(this.wanted) > config.stretch || paw.short > config.short);
    switch (climb.phase) {
      case 'off': return false;
      case 'grab': return climb.progress > (paw.hind ? config.grabHind : config.grabFore);
      case 'dismount': return !paw.hind && paw.holding && climb.progress < config.stepOff;
      case 'windUp': return paw.hind || climb.progress < 0.5;
    }
    if (climb.forward === 0 && climb.left === 0) return this.rest(paw, seconds);
    paw.stepping = -1;
    if (stretched) return false;
    const gait = clips.scrambling > 0.5 ? bounds : steps;
    const starts = paw.hind ? gait.hind : gait.fore;
    const at = (((clips.climbStride - (starts[paw.side] ?? 0)) % 1) + 1) % 1;
    return at < gait.duty;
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
