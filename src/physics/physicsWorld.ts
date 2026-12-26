import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion, Vector3 } from 'three';
import { createGroundGeometry, createRockGeometry } from '../world/geometry';
import { SWING_FRAME, TRUNK, type WorldLayout } from '../world/layout';

const DOWN = { x: 0, y: -1, z: 0 };
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };

/** Collision queries against the static world. The only file that knows Rapier. */
export class PhysicsWorld {
  private readonly balls = new Map<number, RAPIER.Ball>();

  private constructor(private readonly world: RAPIER.World) {}

  static async create(layout: WorldLayout): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    addColliders(world, layout);
    // One step builds the query structures. Nothing here ever moves.
    world.step();
    return new PhysicsWorld(world);
  }

  /** Distance a sphere can travel along a unit direction, or null if clear. */
  castSphere(from: Vector3, direction: Vector3, radius: number, distance: number): number | null {
    const hit = this.world.castShape(from, NO_TURN, direction, this.ball(radius), 0, distance, true);
    return hit ? hit.time_of_impact : null;
  }

  /** Height of the first surface below a point, or null. */
  heightBelow(x: number, y: number, z: number, distance: number): number | null {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y, z }, DOWN), distance, true);
    return hit ? y - hit.timeOfImpact : null;
  }

  /**
   * How far a sphere overlaps the nearest surface.
   * Writes the outward direction to `normal` and returns the depth (0 if clear).
   */
  overlap(centre: Vector3, radius: number, normal: Vector3): number {
    const nearest = this.world.projectPoint(centre, false);
    if (!nearest) return 0;
    normal.copy(centre).sub(nearest.point as Vector3);
    const distance = normal.length();
    if (distance < 1e-6) return 0;
    normal.divideScalar(nearest.isInside ? -distance : distance);
    return Math.max(0, nearest.isInside ? radius + distance : radius - distance);
  }

  private ball(radius: number): RAPIER.Ball {
    let ball = this.balls.get(radius);
    if (!ball) this.balls.set(radius, (ball = new RAPIER.Ball(radius)));
    return ball;
  }
}

function addColliders(world: RAPIER.World, layout: WorldLayout): void {
  const add = (shape: RAPIER.ColliderDesc | null, x = 0, y = 0, z = 0, turn = new Quaternion()): void => {
    if (!shape) throw new Error('Could not build a collision shape');
    world.createCollider(shape.setTranslation(x, y, z).setRotation(turn));
  };

  const ground = createGroundGeometry();
  add(RAPIER.ColliderDesc.trimesh(
    new Float32Array(ground.getAttribute('position').array),
    new Uint32Array(ground.getIndex()?.array ?? []),
  ));

  for (const tree of layout.trees) {
    // A plain cylinder at the trunk's lower girth: simple and predictable.
    const half = (TRUNK.height / 2) * tree.scale;
    const radius = ((TRUNK.bottom + TRUNK.top) / 2 + 0.05) * tree.scale;
    add(RAPIER.ColliderDesc.cylinder(half, radius), tree.x, tree.y + half - 0.1, tree.z);
  }

  const rockPoints = createRockGeometry().getAttribute('position').array;
  for (const rock of layout.rocks) {
    const scaled = new Float32Array(rockPoints.length);
    for (let i = 0; i < scaled.length; i++) scaled[i] = (rockPoints[i] ?? 0) * (rock.size[i % 3] ?? 1);
    add(RAPIER.ColliderDesc.convexHull(scaled), rock.x, rock.y, rock.z, new Quaternion().setFromEuler(new Euler(...rock.turn)));
  }

  for (const { position, size, pitch } of layout.blocks) {
    add(
      RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2),
      ...position,
      new Quaternion().setFromEuler(new Euler(pitch, 0, 0)),
    );
  }
  for (const log of layout.logs) {
    const turn = new Quaternion().setFromEuler(new Euler(0, log.yaw, Math.PI / 2, 'YXZ'));
    add(RAPIER.ColliderDesc.cylinder(log.length / 2, log.radius), ...log.position, turn);
  }
  for (const x of [-1.9, 1.9]) {
    add(RAPIER.ColliderDesc.cylinder(2.1, 0.15), SWING_FRAME.x + x, 2, SWING_FRAME.z);
  }
}
