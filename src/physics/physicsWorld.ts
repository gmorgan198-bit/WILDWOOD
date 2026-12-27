import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion, Vector3 } from 'three';
import { barkRings, createGroundGeometry, createRockGeometry } from '../world/geometry';
import { giantBlocks } from '../world/giant';
import type { Limb } from '../world/limb';
import { SLIM } from '../world/slim';
import type { Stems } from '../world/stem';
import { SWING_FRAME, TRUNK, type WorldLayout } from '../world/layout';

const DOWN = { x: 0, y: -1, z: 0 };
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };

/** Collision queries against the static world. The only file that knows Rapier. */
export class PhysicsWorld {
  private readonly balls = new Map<number, RAPIER.Ball>();

  private constructor(
    private readonly world: RAPIER.World,
    /** Which limb a collider is part of. */
    private readonly limbOf: ReadonlyMap<number, Limb>,
    private readonly ground: number,
  ) {}

  /** `stems` are the trunks of the layout's own trees, in the same order, for telling them apart. */
  static async create(layout: WorldLayout, limbs: readonly Limb[] = [], stems?: Stems): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const limbOf = new Map<number, Limb>();
    const ground = addColliders(world, layout, stems, limbOf);
    addLimbs(world, limbs, limbOf);
    // One step builds the query structures. Nothing here ever moves.
    world.step();
    return new PhysicsWorld(world, limbOf, ground);
  }

  /** Distance a sphere can travel along a unit direction, or null if clear. */
  castSphere(from: Vector3, direction: Vector3, radius: number, distance: number): number | null {
    const hit = this.world.castShape(from, NO_TURN, direction, this.ball(radius), 0, distance, true);
    return hit ? hit.time_of_impact : null;
  }

  /** Height of the first surface below a point, or null. */
  heightBelow(x: number, y: number, z: number, distance: number): number | null {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y, z }, DOWN), distance, true);
    // Starting inside a trunk says nothing about the floor beside it.
    if (hit?.timeOfImpact === 0 && this.limbOf.has(hit.collider.handle)) return this.floorBelow(x, y, z, distance);
    return hit ? y - hit.timeOfImpact : null;
  }

  /** As `heightBelow`, but looks straight through trunks and branches. */
  floorBelow(x: number, y: number, z: number, distance: number): number | null {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y, z }, DOWN), distance, true,
      undefined, undefined, undefined, undefined, (collider) => !this.limbOf.has(collider.handle));
    return hit ? y - hit.timeOfImpact : null;
  }

  /**
   * How far a sphere overlaps the nearest surface.
   * Writes the outward direction to `normal` and returns the depth (0 if clear).
   */
  overlap(centre: Vector3, radius: number, normal: Vector3): number {
    return depthInto(this.world.projectPoint(centre, false), centre, radius, normal);
  }

  /** As `overlap`, for a climber: ignores the ground and the limb it is holding. */
  overlapBeside(limb: Limb, centre: Vector3, radius: number, normal: Vector3): number {
    const nearest = this.world.projectPoint(centre, false, undefined, undefined, undefined, undefined,
      (collider) => collider.handle !== this.ground && this.limbOf.get(collider.handle) !== limb);
    return depthInto(nearest, centre, radius, normal);
  }

  /** How far a climber's sphere can go before meeting something other than its limb or the ground. */
  roomBeside(limb: Limb, from: Vector3, direction: Vector3, radius: number, distance: number): number {
    const hit = this.world.castShape(from, NO_TURN, direction, this.ball(radius), 0, distance, true,
      undefined, undefined, undefined, undefined,
      (collider) => collider.handle !== this.ground && this.limbOf.get(collider.handle) !== limb);
    return hit ? hit.time_of_impact : distance;
  }

  private ball(radius: number): RAPIER.Ball {
    let ball = this.balls.get(radius);
    if (!ball) this.balls.set(radius, (ball = new RAPIER.Ball(radius)));
    return ball;
  }
}

function depthInto(nearest: RAPIER.PointColliderProjection | null, centre: Vector3, radius: number, normal: Vector3): number {
  if (!nearest) return 0;
  normal.copy(centre).sub(nearest.point as Vector3);
  const distance = normal.length();
  if (distance < 1e-6) return 0;
  normal.divideScalar(nearest.isInside ? -distance : distance);
  return Math.max(0, nearest.isInside ? radius + distance : radius - distance);
}

/** One tapered block per stretch of limb, matching the drawn bark. */
function addLimbs(world: RAPIER.World, limbs: readonly Limb[], limbOf: Map<number, Limb>): void {
  for (const limb of limbs) {
    const rings = barkRings(limb);
    for (let i = 0; i < rings.length - 1; i++) {
      const points = [...(rings[i] ?? []), ...(rings[i + 1] ?? [])].flatMap((point) => point.toArray());
      const shape = RAPIER.ColliderDesc.convexHull(new Float32Array(points));
      if (!shape) throw new Error(`Could not build a collision shape for ${limb.data.name}`);
      limbOf.set(world.createCollider(shape).handle, limb);
    }
  }
}

/** Returns the ground's collider. */
function addColliders(world: RAPIER.World, layout: WorldLayout, stems: Stems | undefined, limbOf: Map<number, Limb>): number {
  const add = (shape: RAPIER.ColliderDesc | null, x = 0, y = 0, z = 0, turn = new Quaternion()): number => {
    if (!shape) throw new Error('Could not build a collision shape');
    return world.createCollider(shape.setTranslation(x, y, z).setRotation(turn)).handle;
  };

  const ground = createGroundGeometry(layout.river);
  const groundHandle = add(RAPIER.ColliderDesc.trimesh(
    new Float32Array(ground.getAttribute('position').array),
    new Uint32Array(ground.getIndex()?.array ?? []),
  ));

  const belongs = (handle: number, stem: Limb | undefined): void => {
    if (stem?.data.climbable) limbOf.set(handle, stem);
  };
  for (const [i, tree] of layout.trees.entries()) {
    if (layout.river) {
      // Tapered like the drawn trunk, all the way up.
      const ring = (up: number, radius: number): number[] => Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2;
        return [Math.sin(angle) * radius * tree.scale, up * tree.scale, Math.cos(angle) * radius * tree.scale];
      }).flat();
      belongs(add(RAPIER.ColliderDesc.convexHull(new Float32Array([...ring(-0.2, SLIM.radius), ...ring(SLIM.height, SLIM.radius * 0.2)])), tree.x, tree.y, tree.z), stems?.trees[i]);
      continue;
    }
    // A plain cylinder at the trunk's lower girth: simple and predictable.
    const half = (TRUNK.height / 2) * tree.scale;
    const radius = ((TRUNK.bottom + TRUNK.top) / 2 + 0.05) * tree.scale;
    add(RAPIER.ColliderDesc.cylinder(half, radius), tree.x, tree.y + half - 0.1, tree.z);
  }

  for (const [i, giant] of layout.giants.entries()) {
    const turn = new Quaternion().setFromEuler(new Euler(0, giant.yaw, 0));
    for (const block of giantBlocks(giant.radius, giant.tall)) belongs(add(RAPIER.ColliderDesc.convexHull(block), giant.x, giant.y, giant.z, turn), stems?.giants[i]);
  }

  const rockPoints = createRockGeometry().getAttribute('position').array;
  for (const rock of [...layout.rocks, ...layout.riverRocks]) {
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
    const turn = new Quaternion().setFromEuler(new Euler(0, log.yaw, Math.PI / 2 + (log.pitch ?? 0), 'YXZ'));
    add(RAPIER.ColliderDesc.cylinder(log.length / 2, log.radius), ...log.position, turn);
  }
  for (const x of [-1.9, 1.9]) {
    add(RAPIER.ColliderDesc.cylinder(2.1, 0.15), SWING_FRAME.x + x, 2, SWING_FRAME.z);
  }
  return groundHandle;
}
