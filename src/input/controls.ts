import type { CharacterMovement } from '../character/characterMovement';

/** What a press asks the movement code for. Holding matters for some of them. */
export type Command = 'jump' | 'fold' | 'action' | 'crouch';
export type IconName = 'jump' | 'up' | 'down' | 'dive' | 'climb' | 'letGo' | 'fold' | 'glide' | 'crouch' | 'push';

export interface ButtonOffer {
  readonly label: string;
  readonly icon: IconName;
  readonly command: Command;
  /** Lit while what it switches is on. */
  readonly on?: boolean;
}

/**
 * The three places a button can be. Each keeps its meaning whatever the creature is doing:
 * `main` jumps or leaves what it is on, `low` goes down, `top` climbs, goes up or crouches.
 */
export interface Controls {
  readonly main: ButtonOffer;
  readonly low: ButtonOffer | null;
  readonly top: ButtonOffer | null;
}

const JUMP: ButtonOffer = { label: 'Jump', icon: 'jump', command: 'jump' };
const LEAP: ButtonOffer = { label: 'Leap', icon: 'jump', command: 'jump' };
const GLIDE: ButtonOffer = { label: 'Glide', icon: 'glide', command: 'jump' };
const FOLD: ButtonOffer = { label: 'Fold', icon: 'fold', command: 'fold' };
const LET_GO: ButtonOffer = { label: 'Let go', icon: 'letGo', command: 'jump' };
const RISE: ButtonOffer = { label: 'Up', icon: 'up', command: 'jump' };
const DROP: ButtonOffer = { label: 'Drop', icon: 'down', command: 'action' };
const PULL_UP: ButtonOffer = { label: 'Up', icon: 'up', command: 'jump' };
const UNDER: ButtonOffer = { label: 'Under', icon: 'down', command: 'action' };
const DIVE: ButtonOffer = { label: 'Dive', icon: 'dive', command: 'crouch' };
const DOWN: ButtonOffer = { label: 'Down', icon: 'down', command: 'crouch' };
const CLIMB: ButtonOffer = { label: 'Climb', icon: 'climb', command: 'action' };
const VINE_UP: ButtonOffer = { label: 'Up', icon: 'up', command: 'action' };
const CROUCH: ButtonOffer = { label: 'Crouch', icon: 'crouch', command: 'crouch' };
const CROUCHED: ButtonOffer = { ...CROUCH, on: true };
const PUSH: ButtonOffer = { label: 'Push', icon: 'push', command: 'action' };

/** @param pushable whether there is something here to push. */
export function chooseControls(movement: CharacterMovement, pushable: boolean): Controls {
  const { swinger, swimmer, glider, branch, under } = movement;
  const climber = movement.rock.active ? movement.rock : movement.climber;
  if (swinger.active) return { main: LET_GO, low: DOWN, top: VINE_UP };
  if (swimmer.active) return swimmer.under > 0.5 ? { main: RISE, low: DOWN, top: null } : { main: LEAP, low: DIVE, top: movement.canClimb ? CLIMB : null };
  if (glider.active) return { main: FOLD, low: DIVE, top: null };
  if (branch.active) {
    // Beside the trunk there is no dropping: it climbs back on instead.
    if (branch.atTrunk) return { main: JUMP, low: null, top: CLIMB };
    return { main: JUMP, low: branch.phase !== 'hold' ? null : branch.crouched ? UNDER : DROP, top: branch.crouched ? CROUCHED : CROUCH };
  }
  if (under.active) return { main: PULL_UP, low: under.phase === 'hold' ? DROP : null, top: null };
  if (climber.active) return { main: LEAP, low: climber.phase === 'hold' ? DROP : null, top: null };
  if (!movement.grounded) return { main: movement.canGlide ? GLIDE : JUMP, low: null, top: null };
  return { main: JUMP, low: null, top: pushable ? PUSH : movement.canClimb ? CLIMB : null };
}
