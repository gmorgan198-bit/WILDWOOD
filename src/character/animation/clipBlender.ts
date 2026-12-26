import { type AnimationAction, AnimationMixer, MathUtils } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const NAMES = ['idle', 'walk', 'jog', 'sprint', 'crouch', 'rise', 'fall', 'land'] as const;
type ClipName = (typeof NAMES)[number];
type Weights = Record<ClipName, number>;
const GAITS = ['walk', 'jog', 'sprint'] as const;

const zero = (): Weights => ({ idle: 0, walk: 0, jog: 0, sprint: 0, crouch: 0, rise: 0, fall: 0, land: 0 });

/**
 * Chooses and blends clips. Weights always move smoothly and always sum to one,
 * so no transition can pop. Gaits share one stride clock tied to ground speed.
 */
export class ClipBlender {
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<ClipName, AnimationAction>;
  private readonly weights: Weights = { ...zero(), idle: 1 };
  private stride = 0;
  private clock = 0;
  private landClock = 1;
  private landingsSeen = 0;

  constructor(private readonly rig: CreatureRig) {
    this.mixer = new AnimationMixer(rig.model);
    this.actions = Object.fromEntries(
      NAMES.map((name) => {
        const action = this.mixer.clipAction(rig.clip(name));
        action.play();
        // Time is set by hand every frame.
        action.timeScale = 0;
        return [name, action];
      }),
    ) as Record<ClipName, AnimationAction>;
  }

  update(view: CharacterView, seconds: number): void {
    this.clock += seconds;
    this.landClock += seconds;
    if (view.landings !== this.landingsSeen) {
      this.landingsSeen = view.landings;
      this.landClock = 0;
    }
    this.easeWeights(this.chooseWeights(view), view, seconds);
    this.advanceStride(view.speed, seconds);
    this.setTimes();

    this.rig.restoreClean();
    this.mixer.update(0);
    this.rig.rememberClean();
  }

  private chooseWeights(view: CharacterView): Weights {
    const wanted = zero();
    if (view.state === 'crouch') wanted.crouch = 1;
    else if (!view.grounded) {
      // Floats from the stretched leap into the braced fall around the peak.
      const falling = MathUtils.smoothstep(-view.verticalSpeed, -1.6, 2.6);
      wanted.rise = 1 - falling;
      wanted.fall = falling;
    } else {
      this.chooseGaits(wanted, view.speed);
      const settle = this.landClock / this.actions.land.getClip().duration;
      if (settle < 1) {
        // A standing landing plays in full; at speed the stride takes over.
        const strength = MathUtils.clamp(view.landingImpact / 5, 0, 1) * (1 - 0.8 * MathUtils.smoothstep(view.speed, 0.5, 3));
        const land = strength * (1 - MathUtils.smoothstep(settle, 0.55, 1));
        for (const name of NAMES) wanted[name] *= 1 - land;
        wanted.land = land;
      }
    }
    return wanted;
  }

  private chooseGaits(wanted: Weights, speed: number): void {
    const { idleToWalk, walkToJog, jogToSprint } = config.gaitBlend;
    const walking = MathUtils.smoothstep(speed, idleToWalk[0], idleToWalk[1]);
    const jogging = MathUtils.smoothstep(speed, walkToJog[0], walkToJog[1]);
    const sprinting = MathUtils.smoothstep(speed, jogToSprint[0], jogToSprint[1]);
    wanted.idle = 1 - walking;
    wanted.walk = walking * (1 - jogging);
    wanted.jog = jogging * (1 - sprinting);
    wanted.sprint = sprinting;
  }

  private easeWeights(wanted: Weights, view: CharacterView, seconds: number): void {
    const rate = view.state === 'crouch' ? 30 : view.grounded ? config.blendRate.ground : config.blendRate.air;
    let total = 0;
    for (const name of NAMES) {
      this.weights[name] = MathUtils.damp(this.weights[name], wanted[name], rate, seconds);
      if (this.weights[name] < 0.001) this.weights[name] = 0;
      total += this.weights[name];
    }
    for (const name of NAMES) this.actions[name].setEffectiveWeight(this.weights[name] / total);
  }

  /** Stride rate follows real speed, so planted paws stay planted. */
  private advanceStride(speed: number, seconds: number): void {
    let rate = 0;
    let total = 0;
    for (const gait of GAITS) {
      const weight = this.weights[gait];
      rate += (weight * speed) / config.gaits[gait].speed / this.actions[gait].getClip().duration;
      total += weight;
    }
    if (total > 0) this.stride = (this.stride + (rate / total) * seconds) % 1;
  }

  private setTimes(): void {
    for (const gait of GAITS) this.setTime(gait, this.stride);
    for (const name of ['idle', 'crouch', 'rise', 'fall'] as const) {
      this.setTime(name, (this.clock / this.actions[name].getClip().duration) % 1);
    }
    this.setTime('land', Math.min(this.landClock / this.actions.land.getClip().duration, 0.999));
  }

  private setTime(name: ClipName, progress: number): void {
    const action = this.actions[name];
    action.time = progress * action.getClip().duration;
  }
}

