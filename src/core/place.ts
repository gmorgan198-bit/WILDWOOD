/** Somewhere to stand, and which way to face. */
export interface Place { x: number; y: number; z: number; yaw: number }

const KEY = 'wildwood.place';

/** Where the creature was last time, if that is known and inside the world. */
export function loadPlace(edge: number): Place | null {
  try {
    const { x, y, z, yaw } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Place, unknown>>;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number' || typeof yaw !== 'number') return null;
    return [x, y, z, yaw].every(Number.isFinite) && Math.hypot(x, z) < edge ? { x, y, z, yaw } : null;
  } catch {
    // Storage can be blocked or corrupt. It then begins at the start.
    return null;
  }
}

export function savePlace(place: Place): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // It begins at the start next time.
  }
}
