import { type AnimationAction, AnimationMixer, MathUtils } from 'three';
import { creatureConfig as config } from '../../data/creature';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const NAMES = ['idle', 'walk', 'jog', 'sprint', 'charge', 'launch', 'bound', 'leap', 'fall', 'land',
  'cling', 'climb', 'climbDown', 'climbLeft', 'climbRight', 'scramble', 'grab'] as const;
type ClipName = (typeof NAMES)[number];
type Weights = Record<ClipName, number>;
const GAITS = ['walk', 'jog', 'sprint', 'charge'] as const;

const CLIMBS = ['climb', 'climbDown', 'climbLeft', 'climbRight', 'scramble'] as const;

const zero = (): Weights => Object.fromEntries(NAMES.map((name) => [name, 0])) as Weights;

/**
 * Chooses and blends clips. Weights always move smoothly and always sum to one,
 * so no transition can pop. Gaits share one stride clock tied to ground speed.
 */
export class ClipBlender {
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<ClipName, AnimationAction>;
  private readonly weights: Weights = { ...zero(), idle: 1 };
  private stride = 0;
  /** 0..1 through one climbing cycle. */
  climbStride = 0;
  /** Share of the climb that is a scramble. */
  scrambling = 0;
  private clock = 0;
  private landClock = 1;
  private landingsSeen = 0;
  private flight = 0;
  private sinceTree = 9;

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
    this.easeWeights(this.chooseWeights(view, seconds), view, seconds);
    if (view.climb.phase === 'off') this.advanceStride(view.speed, seconds);
    this.setTimes(view, seconds);

    this.rig.restoreClean();
    this.mixer.update(0);
    this.rig.rememberClean();
  }

  private chooseWeights(view: CharacterView, seconds: number): Weights {
    const wanted = zero();
    if (view.climb.phase !== 'off' && view.climb.phase !== 'windUp') {
      this.chooseClimb(wanted, view, seconds);
    } else if (view.state === 'crouch') {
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

  /**
   * Each clip covers a known stretch of bark a cycle, so its share is the share of
   * the real movement it accounts for. That keeps diagonals from slipping too.
   */
  private chooseClimb(wanted: Weights, { climb }: CharacterView, seconds: number): void {
    if (climb.phase === 'grab') {
      wanted.grab = 1;
      return;
    }
    if (climb.phase === 'dismount') {
      wanted.idle = MathUtils.smoothstep(climb.progress, 0.15, 0.75);
      wanted.cling = 1 - wanted.idle;
      return;
    }
    const { cycle, slowest, toScramble } = config.climb;
    const { forward, left } = climb;
    this.scrambling = MathUtils.smoothstep(forward, toScramble[0], toScramble[1]);
    const ahead = forward > 0 ? MathUtils.lerp(cycle.climb, cycle.scramble, this.scrambling) : cycle.climbDown;
    const alongShare = Math.abs(forward) / ahead;
    const sideShare = Math.abs(left) / cycle.side;
    const total = alongShare + sideShare;
    if (total > 0.02) {
      const rate = Math.max(total, slowest);
      this.climbStride = (this.climbStride + rate * seconds) % 1;
      if (forward > 0) {
        wanted.scramble = (alongShare / rate) * this.scrambling;
        wanted.climb = (alongShare / rate) * (1 - this.scrambling);
      } else {
        wanted.climbDown = alongShare / rate;
      }
      wanted[left > 0 ? 'climbLeft' : 'climbRight'] = sideShare / rate;
      wanted.cling = 1 - total / rate;
    } else {
      wanted.cling = 1;
    }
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
    // From the last grip until well clear of the tree, poses change gently.
    this.sinceTree = view.climb.phase === 'off' ? this.sinceTree + seconds : 0;
    const leaving = this.sinceTree < config.climb.leaveSeconds && !view.grounded;
    const rate = leaving ? config.climb.blendRate : view.state === 'crouch' ? launch : view.grounded && !touchingDown ? ground : air;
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
    for (const climb of CLIMBS) this.setTime(climb, this.climbStride);
    if (view.climb.phase === 'grab') this.setTime('grab', Math.min(view.climb.progress, 0.999));
    for (const name of ['idle', 'fall', 'cling'] as const) {
      this.setTime(name, (this.clock / this.actions[name].getClip().duration) % 1);
    }
    if (view.state === 'crouch') {
      this.setTime('launch', Math.min(view.launchProgress, 0.999));
      this.setTime('bound', Math.min(view.launchProgress, 0.999));
      this.flight = 0;
    } else if (!view.grounded && view.climb.phase === 'off') {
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

