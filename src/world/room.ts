import { Vector3 } from 'three';
import type { Place } from '../core/place';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { nearLake } from './lake';
import { groundHeight } from './layout';
import { nearWater } from './river';

const UP = new Vector3(0, 1, 0);
const at = new Vector3();

/**
 * The nearest place to stand to one that was saved. An update may have put a rock or a tree there
 * since, or taken away what it stood on. What is solid near by must have been made.
 */
export function findRoom(physics: PhysicsWorld, { x, y, z, yaw }: Place): Place {
  // Along the whole back. A sphere that starts inside something can't go anywhere.
  const clear = (px: number, py: number, pz: number): boolean => [-0.35, 0, 0.35].every((along) =>
    physics.castSphere(at.set(px + Math.sin(yaw) * along, py + 0.5, pz + Math.cos(yaw) * along), UP, 0.34, 0.2) === null);
  const under = physics.heightBelow(x, y + 0.5, z, 1.2);
  if (under !== null && !nearLake(x, z, 0) && clear(x, under, z)) return { x, y: under, z, yaw };
  // Round and round, further out each time: as far as the shore, if a lake has come since.
  for (let i = 0; i < 14000; i++) {
    const [far, angle] = [0.35 * Math.sqrt(i), i * 2.4];
    const [px, pz] = [x + Math.sin(angle) * far, z + Math.cos(angle) * far];
    const ground = groundHeight(px, pz);
    if (!nearWater(px, pz, 0.5) && clear(px, ground, pz)) return { x: px, y: ground, z: pz, yaw };
  }
  return { x: 0, y: groundHeight(0, 0), z: 0, yaw: 0 };
}
