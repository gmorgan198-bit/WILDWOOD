import { type AnimationAction, AnimationMixer, MathUtils } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const NAMES = ['idle', 'walk', 'jog', 'sprint', 'charge', 'launch', 'bound', 'leap', 'fall', 'land'] as const;
type ClipName = (typeof NAMES)[number];
type Weights = Record<ClipName, number>;
const GAITS = ['walk', 'jog', 'sprint', 'charge'] as const;

const zero = (): Weights => ({ idle: 0, walk: 0, jog: 0, sprint: 0, charge: 0, launch: 0, bound: 0, leap: 0, fall: 0, land: 0 });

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
  private flight = 0;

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
      // Come down into the stride on the forepaws.
      this.stride = config.landingStride;
    }
    this.easeWeights(this.chooseWeights(view), view, seconds);
    this.advanceStride(view.speed, seconds);
    this.setTimes(view, seconds);

    this.rig.restoreClean();
    this.mixer.update(0);
    this.rig.rememberClean();
  }

  private chooseWeights(view: CharacterView): Weights {
    const wanted = zero();
    if (view.state === 'crouch') {
      wanted.bound = MathUtils.smoothstep(view.speed, 1.2, 3);
      wanted.launch = 1 - wanted.bound;
    } else if (!view.grounded) {
      // One continuous leap. Only a long drop falls back to bracing.
      wanted.fall = MathUtils.smoothstep(-view.verticalSpeed, 1, 4) * MathUtils.smoothstep(view.landingIn, 0.3, 0.6);
      wanted.leap = 1 - wanted.fall;
    } else {
      this.chooseGaits(wanted, view.speed);
      const settle = this.landClock / this.actions.land.getClip().duration;
      if (settle < 1) {
        // A standing landing plays in full; at speed the stride takes over.
        const strength = MathUtils.clamp(view.landingImpact / 4, 0, 1) * (1 - MathUtils.smoothstep(view.speed, 1.5, 4));
        const land = strength * (1 - MathUtils.smoothstep(settle, 0.6, 1));
        for (const name of NAMES) wanted[name] *= 1 - land;
        wanted.land = land;
      }
    }
    return wanted;
  }

  private chooseGaits(wanted: Weights, speed: number): void {
    const { idleToWalk, walkToJog, jogToSprint, sprintToCharge } = config.gaitBlend;
    const walking = MathUtils.smoothstep(speed, idleToWalk[0], idleToWalk[1]);
    const jogging = MathUtils.smoothstep(speed, walkToJog[0], walkToJog[1]);
    const sprinting = MathUtils.smoothstep(speed, jogToSprint[0], jogToSprint[1]);
    const charging = MathUtils.smoothstep(speed, sprintToCharge[0], sprintToCharge[1]);
    wanted.idle = 1 - walking;
    wanted.walk = walking * (1 - jogging);
    wanted.jog = jogging * (1 - sprinting);
    wanted.sprint = sprinting * (1 - charging);
    wanted.charge = sprinting * charging;
  }

  private easeWeights(wanted: Weights, view: CharacterView, seconds: number): void {
    const { ground, launch, air } = config.blendRate;
    const touchingDown = this.landClock < 0.15;
    const rate = view.state === 'crouch' ? launch : view.grounded && !touchingDown ? ground : air;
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

  private setTimes(view: CharacterView, seconds: number): void {
    for (const gait of GAITS) this.setTime(gait, this.stride);
    for (const name of ['idle', 'fall'] as const) {
      this.setTime(name, (this.clock / this.actions[name].getClip().duration) % 1);
    }
    if (view.state === 'crouch') {
      this.setTime('launch', Math.min(view.launchProgress, 0.999));
      this.setTime('bound', Math.min(view.launchProgress, 0.999));
      this.flight = 0;
    } else if (!view.grounded) {
      // Chases the predicted arc, so a changed landing never snaps the pose.
      this.flight = this.flight === 0 && view.airProgress > 0.4
        ? view.airProgress
        : MathUtils.damp(this.flight, view.airProgress, 26, seconds);
      this.setTime('launch', 0.999);
      this.setTime('bound', 0.999);
      this.setTime('leap', Math.min(this.flight, 0.999));
    } else {
      this.flight = 0;
    }
    this.setTime('land', Math.min(this.landClock / this.actions.land.getClip().duration, 0.999));
  }

  private setTime(name: ClipName, progress: number): void {
    const action = this.actions[name];
    action.time = progress * action.getClip().duration;
  }
}

