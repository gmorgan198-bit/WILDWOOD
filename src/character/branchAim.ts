import { Vector3 } from 'three';
import { branchConfig } from '../data/branches';
import { movementConfig } from '../data/movement';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { type Limb, limbPoint } from '../world/limb';
import type { LimbIndex } from '../world/limbIndex';

const { aim, jump } = branchConfig;
const { riseGravity, fallGravity } = movementConfig.jump;
const APEX = (jump.up * jump.up) / (2 * riseGravity);

/** Most paths worth checking for obstacles, so a jump never costs a frame. */
const TRIES = 12;

/**
 * Slight help with a jump from a branch. If another branch lies close to where the jump
 * would go anyway, returns the level velocity that lands on it. Otherwise null.
 */
export function aimAtBranch(
  physics: PhysicsWorld, limbs: LimbIndex, from: Limb | null, feet: Vector3, yaw: number, speed: number, pushed: boolean,
): Vector3 | null {
  const here = limbPoint();
  const point = new Vector3();
  const normal = new Vector3();
  const widest = pushed ? aim.angle : aim.angleStill;
  const options: { cost: number; branch: Limb; time: number; velocity: Vector3 }[] = [];
  for (const { branch, exit } of limbs.junctions) {
    if (branch === from) continue;
    const last = branch.climbEnd - branchConfig.fromTip.away;
    for (let along = exit + branchConfig.fromTrunk.away; along < last; along += 0.08) {
      const { centre, radius } = branch.at(along, here);
      if (radius < aim.thinnest) break;
      const rise = centre.y + radius - feet.y;
      if (rise > APEX - 0.08 || rise < -4) continue;
      const [dx, dz] = [centre.x - feet.x, centre.z - feet.z];
      const away = Math.hypot(dx, dz);
      const time = jump.up / riseGravity + Math.sqrt((2 * (APEX - rise)) / fallGravity);
      const needed = away / time;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw)));
      const ratio = needed / speed;
      if (off > widest || ratio < aim.slowest || ratio > aim.fastest || needed < aim.leastSpeed) continue;
      // Closest to what was asked for, and rather not the very tip.
      const cost = off / widest + Math.abs(ratio - 1) + Math.max(0, 0.09 - radius) * 8;
      options.push({ cost, branch, time, velocity: new Vector3(dx / time, 0, dz / time) });
    }
  }
  options.sort((a, b) => a.cost - b.cost);
  const found = options.slice(0, TRIES).find(({ branch, time, velocity: { x, z } }) => clearFlight(physics, from, branch, feet, x, z, time, point, normal));
  return found?.velocity ?? null;
}

/** Whether the whole body gets there without touching anything on the way. */
function clearFlight(physics: PhysicsWorld, from: Limb | null, target: Limb, feet: Vector3, vx: number, vz: number, time: number, point: Vector3, normal: Vector3): boolean {
  const speed = Math.hypot(vx, vz);
  const top = jump.up / riseGravity;
  for (let t = 0.04; t < time; t += 0.03) {
    const height = t < top ? jump.up * t - (riseGravity * t * t) / 2 : APEX - (fallGravity * (t - top) ** 2) / 2;
    // Coming down past the branch it left, it would land there instead.
    if (from && t > top - 0.08 && from.gap(point.set(feet.x + vx * t, feet.y + height, feet.z + vz * t)) < branchConfig.land.beside + 0.12) return false;
    if (t > time - 0.05) continue;
    // The body stretches out along the flight as it twists round from the branch.
    const level = Math.min(t / jump.turn, 1);
    for (const sphere of movementConfig.body.spheres) {
      const ahead = t + (sphere.forward * level) / speed;
      point.set(feet.x + vx * ahead, feet.y + height + sphere.height, feet.z + vz * ahead);
      const reach = sphere.radius + aim.clear;
      // Only at the end may it meet the target, and then from above.
      if ((t < time - 0.2 ? physics.overlap(point, reach, normal) : physics.overlapBeside(target, point, reach, normal)) > 0) return false;
    }
  }
  return true;
}
