import { type Bone, MathUtils, type Object3D, Vector3 } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { PhysicsWorld } from '../../physics/physicsWorld';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';
import { Spring } from './spring';
import { TwoBoneSolver } from './twoBoneSolver';

interface Leg {
  upper: Bone;
  lower: Bone;
  end: Bone;
  pad: Bone;
  readonly hind: boolean;
  /** Smoothed ground height under this paw, relative to the character. */
  ground: number;
  readonly target: Vector3;
}

const PROBE_UP = 0.35;
const PROBE_DOWN = 0.4;
const MAX_ADJUST = 0.16;
/** Height of a planted paw's joint above the ground. */
const PAD_HEIGHT = 0.02;

/**
 * Fits the animated paws to the real ground and lets the legs soak up landings.
 * The clip still decides where each paw goes; this only corrects its height.
 */
export class FootPlacement {
  private readonly legs: Leg[];
  private readonly hips: Bone;
  private readonly squash = new Spring(config.landing.stiffness, config.landing.damping);
  /** Height the body still has to sink after its paws have touched down. */
  private ride = 0;
  private landingsSeen = 0;
  private strength = 0;
  private active = true;
  private readonly pad = new Vector3();
  private readonly solver = new TwoBoneSolver();

  constructor(rig: CreatureRig, private readonly physics: PhysicsWorld) {
    this.hips = rig.bone('hips');
    const leg = (side: string, names: readonly [string, string, string, string]): Leg => ({
      upper: rig.bone(names[0] + side), lower: rig.bone(names[1] + side), end: rig.bone(names[2] + side),
      pad: rig.bone(names[3] + side), hind: names[0] === 'thigh', ground: 0, target: new Vector3(),
    });
    this.legs = ['L', 'R'].flatMap((side) => [
      leg(side, ['upperArm', 'foreArm', 'hand', 'fingers']),
      leg(side, ['thigh', 'shin', 'foot', 'toes']),
    ]);
  }

  /** @param body the tilted node the skeleton hangs from, with matrices up to date. */
  update(body: Object3D, view: CharacterView, seconds: number): void {
    // On a tree the grip layer places the paws instead.
    this.active = view.climb.phase === 'off';
    this.strength = MathUtils.damp(this.strength, view.grounded ? 1 : 0, view.grounded ? 22 : 14, seconds);
    const crouch = this.absorbLanding(view, seconds);
    if (!this.active) return;

    // Decide where paws belong before the body sinks.
    for (const leg of this.legs) {
      leg.end.getWorldPosition(leg.target);
      leg.target.y += this.correction(leg, body, view, seconds);
      // Forepaws land first; the hind feet come down with the hips.
      if (leg.hind) leg.target.y += this.ride;
    }
    if (Math.abs(crouch) > 0.0005) {
      this.hips.position.y -= crouch;
      this.hips.updateMatrixWorld(true);
    }
    for (const leg of this.legs) this.solver.solve(leg.upper, leg.lower, leg.end, leg.target);
  }

  /**
   * The paws stop at once but the body keeps coming, sinking onto the legs, which
   * fold and recover like a spring.
   */
  private absorbLanding(view: CharacterView, seconds: number): number {
    const { depthPerSpeed, maxDepth, stiffness, ride, rideRate } = config.landing;
    this.ride = MathUtils.damp(this.ride, 0, rideRate, seconds);
    if (view.landings !== this.landingsSeen) {
      this.landingsSeen = view.landings;
      this.ride = view.landingImpact * ride;
      const depth = Math.min(view.landingImpact * depthPerSpeed, maxDepth);
      // Velocity that carries the spring to roughly that depth.
      this.squash.velocity += depth * Math.sqrt(stiffness) * 1.9;
    }
    return MathUtils.clamp(this.squash.update(0, seconds), 0, maxDepth) * this.strength - this.ride;
  }

  /**
   * On the ground, how far to move the paw so its height above the terrain matches
   * the clip. In the air, only enough to stop it passing through the surface.
   */
  private correction(leg: Leg, body: Object3D, view: CharacterView, seconds: number): number {
    leg.pad.getWorldPosition(this.pad);
    const { x, y, z } = this.pad;
    const base = view.position.y;
    const found = view.grounded
      ? this.physics.heightBelow(x, base + PROBE_UP, z, PROBE_UP + PROBE_DOWN)
      : this.physics.floorBelow(x, base + PROBE_UP, z, PROBE_UP + PROBE_DOWN);
    const ground = found === null ? 0 : MathUtils.clamp(found - base, -MAX_ADJUST, MAX_ADJUST);
    leg.ground = MathUtils.damp(leg.ground, ground, 30, seconds);
    // Height the clip intended above flat ground.
    const lift = Math.max(body.worldToLocal(this.pad).y, PAD_HEIGHT);
    const planted = MathUtils.clamp(base + leg.ground + lift - y, -MAX_ADJUST, MAX_ADJUST);
    const clear = found === null ? 0 : MathUtils.clamp(found + PAD_HEIGHT - y, 0, MAX_ADJUST);
    return MathUtils.lerp(clear, planted, this.strength);
  }
}
