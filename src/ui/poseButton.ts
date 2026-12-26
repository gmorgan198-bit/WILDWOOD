import type { CreatureModel } from '../character/creatureModel';
import { creatureConfig } from '../data/creature';

/** Design review only: cycles the static poses. Goes once animation arrives. */
export function setUpPoseButton(button: HTMLButtonElement, creature: CreatureModel): void {
  let index = 0;
  const show = (): void => {
    creature.showPose(index);
    button.textContent = `Pose: ${creatureConfig.poses[index]?.label ?? ''}`;
  };
  button.addEventListener('click', () => {
    index = (index + 1) % creature.poseCount;
    show();
  });
  show();
  button.hidden = false;
}
