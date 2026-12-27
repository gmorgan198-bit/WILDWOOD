import { type Bone, MathUtils, Vector3 } from 'three';
import { creatureConfig } from '../../data/creature';
import { swingingConfig } from '../../data/swinging';
import type { Vine } from '../../world/vine';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';
import { TwoBoneSolver } from './twoBoneSolver';

const config = creatureConfig.swing;

interface Paw {
  upper: Bone;
  lower: Bone;
  end: Bone;
  pad: Bone;
  /** Usual place above or below the middle of the grip. */
  rest: number;
  /** Distance from the top of the vine it holds at, and holds while the body slides past. */
  at: number;
  from: number;
  /** 0..1 through moving to a new hold, 1 when holding. */
  step: number;
}

/** Keeps the forepaws on the vine that is drawn, moving hand over hand when it climbs and sliding when it goes down. */
export class VineGrip {
  private readonly paws: Paw[];
  private vine: Vine | null = null;
  private hands = 0;
  /** Fully closed since taking hold. */
  private closed = false;
  private strength = 0;
  private readonly target = new Vector3();
  private readonly place = new Vector3();
  private readonly out = new Vector3();
  private readonly solver = new TwoBoneSolver();

  constructor(rig: CreatureRig) {
    this.paws = [['L', 0.045], ['R', -0.045]].map(([side, rest]) => ({
      upper: rig.bone(`upperArm${side}`), lower: rig.bone(`foreArm${side}`), end: rig.bone(`hand${side}`), pad: rig.bone(`fingers${side}`),
      rest: rest as number, at: 0, from: 0, step: 1,
    }));
  }

  /** How far each paw is drawn from its hold, for tests. */
  readonly slip = [0, 0];

  update(view: CharacterView, seconds: number): void {
    const { alpha } = view.swing;
    const held = view.swing.vine;
    // The paws go out for a vine before the body gets there.
    const meeting = held ?? (view.swing.stretch > 0 ? view.swing.coming : null);
    if (meeting && meeting !== this.vine) {
      this.vine = meeting;
      this.strength = 0;
      this.closed = false;
      for (const paw of this.paws) paw.step = 1;
    }
    const { vine } = this;
    if (!vine) return;
    // Letting go, the paws open rather than vanish off the vine.
    const most = held ? 1 : meeting === vine ? view.swing.stretch * 0.6 : 0;
    const change = seconds / config.closeSeconds;
    this.strength += MathUtils.clamp(most - this.strength, -change, change);
    if (!held && meeting === vine) this.closed = false;
    if (!held && this.strength === 0 && !meeting) {
      this.vine = null;
      this.slip.fill(0);
      return;
    }
    if (this.strength === 1) this.closed = true;
    const hands = held ? view.swing.hands : meeting === vine ? view.swing.reach - swingingConfig.hands : this.hands;
    this.hands = hands;
    const settled = this.closed;
    this.out.set(0, 1, 0).applyQuaternion(view.attitude);
    this.paws.forEach((paw, i) => {
      const wanted = hands - paw.rest;
      // While still closing, and sliding down, the vine runs through the paws.
      if (!settled || (wanted > paw.at && paw.step >= 1)) paw.at = settled ? MathUtils.damp(paw.at, wanted, 25, seconds) : wanted;
      const other = this.paws[1 - i] as Paw;
      const off = wanted - paw.at;
      if (paw.step >= 1 && other.step >= 1 && Math.abs(off) > config.regrip) {
        paw.step = 0;
        paw.from = paw.at;
      }
      let lift = 0;
      if (paw.step < 1) {
        paw.step = Math.min(1, paw.step + seconds / config.stepSeconds);
        // Reaches past where it is, so the next hold lasts.
        paw.at = MathUtils.lerp(paw.from, wanted + Math.sign(wanted - paw.from) * config.regrip * 0.7, MathUtils.smoothstep(paw.step, 0, 1));
        lift = Math.sin(Math.PI * paw.step) * config.stepLift;
      }
      vine.drawnAt(paw.at, alpha, this.place);
      paw.pad.getWorldPosition(this.target);
      this.slip[i] = 0;
      const share = MathUtils.smoothstep(this.strength, 0, 1);
      // Moves the wrist by what the pads are out by.
      this.place.addScaledVector(this.out, lift).sub(this.target).multiplyScalar(share);
      paw.end.getWorldPosition(this.target).add(this.place);
      this.solver.solve(paw.upper, paw.lower, paw.end, this.target);
      if (held && settled && paw.step >= 1) this.slip[i] = paw.pad.getWorldPosition(this.target).distanceTo(vine.drawnAt(paw.at, alpha, this.place));
    });
  }
}
