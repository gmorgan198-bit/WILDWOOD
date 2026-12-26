import type { Vector3 } from 'three';

/** Something the player can use when close enough. */
export interface Interactable {
  readonly label: string;
  readonly position: Vector3;
  readonly radius: number;
  interact(from: Vector3): void;
}

export function nearestInteractable(from: Vector3, all: readonly Interactable[]): Interactable | null {
  let best: Interactable | null = null;
  let bestDistance = Infinity;
  for (const item of all) {
    const distance = Math.hypot(item.position.x - from.x, item.position.z - from.z);
    if (distance < item.radius && distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
}
