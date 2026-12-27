import { movementConfig } from '../data/movement';

export type MovementState = 'idle' | 'walk' | 'jog' | 'sprint' | 'crouch' | 'rise' | 'fall' | 'land' | 'grab' | 'climb' | 'cling' | 'dismount'
  | 'descend' | 'turn' | 'pullUp' | 'perch' | 'balance' | 'lurk' | 'crawl'
  | 'glide' | 'dive' | 'flare' | 'swing'
  | 'float' | 'paddle' | 'swim';

/** Everything the state decision may look at. */
export interface MovementFacts {
  grounded: boolean;
  /** Preparing to take off. */
  crouching: boolean;
  horizontalSpeed: number;
  verticalSpeed: number;
  timeSinceLanding: number;
}

const { speed, landing } = movementConfig;

/** Picks the next state. The gaps between up and down thresholds stop flicker. */
export function nextState(current: MovementState, facts: MovementFacts): MovementState {
  if (facts.crouching) return 'crouch';
  if (!facts.grounded) return facts.verticalSpeed > 0.2 ? 'rise' : 'fall';

  const wasAirborne = current === 'fall' || current === 'rise' || current === 'land';
  if (wasAirborne && facts.timeSinceLanding < landing.recovery && facts.horizontalSpeed < speed.jog * 1.2) return 'land';

  const above = (threshold: number, active: boolean): boolean =>
    facts.horizontalSpeed > threshold * (active ? 0.9 : 1.05);
  if (above(speed.jog * 1.25, current === 'sprint')) return 'sprint';
  if (above(speed.walk * 1.35, current === 'jog' || current === 'sprint')) return 'jog';
  if (above(0.08, current !== 'idle')) return 'walk';
  return 'idle';
}
