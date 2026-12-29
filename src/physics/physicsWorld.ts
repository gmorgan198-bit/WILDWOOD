import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, type BufferAttribute, type BufferGeometry, Euler, Quaternion, Vector3 } from 'three';
import { barkRings, createGroundGeometry, createRockGeometry } from '../world/geometry';
import { BOULDER_HEIGHT, cliffConfig } from '../data/rocks';
import { createCrag } from '../world/crag';
import { giantBlocks } from '../world/giant';
import type { Limb } from '../world/limb';
import { SLIM } from '../world/slim';
import type { Stems } from '../world/stem';
import type { Things } from '../world/wild';
import { type Log, type Rock, SWING_FRAME, type Tree, TRUNK, type WorldLayout } from '../world/layout';
import type { Giant } from '../world/forest';

const DOWN = { x: 0, y: -1, z: 0 };
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };

/** Rock that can be climbed, and a box round it. */
interface Climbable { readonly collider: RAPIER.Collider; /** Part of the world itself, not a copy of some of the ground. */ readonly solid: boolean; readonly low: Vector3; readonly high: Vector3 }

/** Rock further off than this is not looked for. */
const ROCK_REACH = 1.6;

/** Collision queries against the static world. The only file that knows Rapier. */
export class PhysicsWorld {
  private readonly balls = new Map<number, RAPIER.Ball>();

  private constructor(
    private readonly world: RAPIER.World,
    /** Which limb a collider is part of. */
    private readonly limbOf: Map<number, Limb>,
    /** Every piece of the ground. */
    private readonly grounds: Set<number>,
    private rocks: readonly Climbable[],
  ) {}

  /** `stems` are the trunks of the layout's own trees, in the same order, for telling them apart. */
  static async create(layout: WorldLayout, limbs: readonly Limb[] = [], stems?: Stems): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const limbOf = new Map<number, Limb>();
    const rocks: Climbable[] = [];
    const ground = addColliders(world, layout, stems, limbOf, rocks);
    for (const limb of limbs) for (const _ of addLimb((shape) => addTo(world, shape), limb, limbOf));
    // One step builds the query structures. Nothing here ever moves.
    world.step();
    return new PhysicsWorld(world, limbOf, new Set([ground]), rocks);
  }

  /** Makes one more square of the world solid, a little at a time. What it returns takes it out again. */
  *addPiece(ground: BufferGeometry | null, { trees, giants, rocks, logs }: Things, stems: Stems, limbs: readonly Limb[]): Generator<void, () => void> {
    const { world, limbOf, grounds } = this;
    const added: RAPIER.Collider[] = [];
    const add: Add = (shape, x, y, z, turn) => {
      const collider = addTo(world, shape, x, y, z, turn);
      added.push(collider);
      return collider;
    };
    const held = (collider: RAPIER.Collider, stem: Limb | undefined): void => {
      if (stem?.data.climbable) limbOf.set(collider.handle, stem);
    };
    if (ground) {
      grounds.add(add(groundShape(ground)).handle);
      yield;
    }
    for (const [i, giant] of giants.entries()) {
      addGiant(add, giant, (collider) => held(collider, stems.giants[i]));
      yield;
    }
    for (const [i, tree] of trees.entries()) held(addSlender(add, tree), stems.trees[i]);
    yield;
    const boulders = rocks.flatMap((rock) => {
      const collider = addRock(add, rock);
      return rock.size[1] >= BOULDER_HEIGHT ? [climbableRock(collider, rock)] : [];
    });
    for (const log of logs) addLog(add, log);
    yield;
    for (const limb of limbs) {
      yield* addLimb(add, limb, limbOf);
      yield;
    }
    this.rocks = [...this.rocks, ...boulders];
    // Nothing is found by the queries until a step has filed it.
    world.step();
    return () => {
      this.rocks = this.rocks.filter((rock) => !boulders.includes(rock));
      for (const collider of added) {
        limbOf.delete(collider.handle);
        grounds.delete(collider.handle);
        // Gone from the queries at once. The next step tidies up after it.
        world.removeCollider(collider, false);
      }
    };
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
      (collider) => !this.grounds.has(collider.handle) && this.limbOf.get(collider.handle) !== limb);
    return depthInto(nearest, centre, radius, normal);
  }

  /** How far a climber's sphere can go before meeting something other than its limb or the ground. */
  roomBeside(limb: Limb, from: Vector3, direction: Vector3, radius: number, distance: number): number {
    const hit = this.world.castShape(from, NO_TURN, direction, this.ball(radius), 0, distance, true,
      undefined, undefined, undefined, undefined,
      (collider) => !this.grounds.has(collider.handle) && this.limbOf.get(collider.handle) !== limb);
    return hit ? hit.time_of_impact : distance;
  }

  /**
   * The climbable rock nearest to a point, and its outward direction. Returns the distance,
   * negative inside the rock, or null when there is none near.
   */
  rockSurface(point: Vector3, onRock: Vector3, normal: Vector3): number | null {
    let best: number | null = null;
    for (const { collider, low, high } of this.rocks) {
      if (point.x < low.x || point.y < low.y || point.z < low.z || point.x > high.x || point.y > high.y || point.z > high.z) continue;
      const found = collider.projectPoint(point, false);
      if (!found) continue;
      const far = Math.hypot(point.x - found.point.x, point.y - found.point.y, point.z - found.point.z);
      const gap = found.isInside ? -far : far;
      if (best !== null && gap >= best) continue;
      best = gap;
      onRock.copy(found.point as Vector3);
      if (far > 1e-5) normal.subVectors(point, onRock).divideScalar(gap);
    }
    return best;
  }

  /** As `overlap`, for a climber on rock: everything but the rock itself. The cliff is part of the ground, so there that is left out too. */
  overlapOffRock(centre: Vector3, radius: number, normal: Vector3): number {
    const cliff = Math.hypot(centre.x - cliffConfig.x, centre.z - cliffConfig.z) < cliffConfig.reach;
    const nearest = this.world.projectPoint(centre, false, undefined, undefined, undefined, undefined,
      (collider) => !(cliff && this.grounds.has(collider.handle)) && !this.rocks.some((rock) => rock.solid && rock.collider.handle === collider.handle));
    return depthInto(nearest, centre, radius, normal);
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
function* addLimb(add: Add, limb: Limb, limbOf: Map<number, Limb>): Generator<void, void> {
  const rings = barkRings(limb);
  for (let i = 0; i < rings.length - 1; i++) {
    if (i % 8 === 7) yield;
    const points = [...(rings[i] ?? []), ...(rings[i + 1] ?? [])].flatMap((point) => point.toArray());
    limbOf.set(add(RAPIER.ColliderDesc.convexHull(new Float32Array(points))).handle, limb);
  }
}

/** A copy of the ground at the cliff in a world of its own, only for finding the nearest rock. */
function addCliff(ground: BufferGeometry, climbed: (collider: RAPIER.Collider, solid: boolean, low: Vector3, high: Vector3) => void): void {
  const at = ground.getAttribute('position');
  const index = ground.getIndex()?.array ?? [];
  const near: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const corner = index[i] as number;
    if (Math.hypot(at.getX(corner) - cliffConfig.x, at.getZ(corner) - cliffConfig.z) < cliffConfig.reach + 1) near.push(corner, index[i + 1] as number, index[i + 2] as number);
  }
  const points = new Map<number, number>();
  const positions: number[] = [];
  const corners = near.map((corner) => {
    let place = points.get(corner);
    if (place === undefined) {
      points.set(corner, (place = points.size));
      positions.push(at.getX(corner), at.getY(corner), at.getZ(corner));
    }
    return place;
  });
  const alone = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const collider = alone.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(positions), new Uint32Array(corners), RAPIER.TriMeshFlags.ORIENTED));
  alone.step();
  const { x, z, reach } = cliffConfig;
  climbed(collider, false, new Vector3(x - reach, -5, z - reach), new Vector3(x + reach, 5, z + reach));
}

type Add = (shape: RAPIER.ColliderDesc | null, x?: number, y?: number, z?: number, turn?: Quaternion) => RAPIER.Collider;

function addTo(world: RAPIER.World, shape: RAPIER.ColliderDesc | null, x = 0, y = 0, z = 0, turn = new Quaternion()): RAPIER.Collider {
  if (!shape) throw new Error('Could not build a collision shape');
  return world.createCollider(shape.setTranslation(x, y, z).setRotation(turn));
}

const groundShape = (ground: BufferGeometry): RAPIER.ColliderDesc =>
  RAPIER.ColliderDesc.trimesh(new Float32Array(ground.getAttribute('position').array), new Uint32Array(ground.getIndex()?.array ?? []));

/** Tapered like the drawn trunk, all the way up. */
function addSlender(add: Add, tree: Tree): RAPIER.Collider {
  const ring = (up: number, radius: number): number[] => Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2;
    return [Math.sin(angle) * radius * tree.scale, up * tree.scale, Math.cos(angle) * radius * tree.scale];
  }).flat();
  return add(RAPIER.ColliderDesc.convexHull(new Float32Array([...ring(-0.2, SLIM.radius), ...ring(SLIM.height, SLIM.radius * 0.2)])), tree.x, tree.y, tree.z);
}

function addGiant(add: Add, giant: Giant, each: (collider: RAPIER.Collider) => void): void {
  const turn = new Quaternion().setFromEuler(new Euler(0, giant.yaw, 0));
  for (const block of giantBlocks(giant.radius, giant.tall)) each(add(RAPIER.ColliderDesc.convexHull(block), giant.x, giant.y, giant.z, turn));
}

const rockPoints = createRockGeometry().getAttribute('position').array;

function addRock(add: Add, rock: Rock): RAPIER.Collider {
  const scaled = new Float32Array(rockPoints.length);
  for (let i = 0; i < scaled.length; i++) scaled[i] = (rockPoints[i] ?? 0) * (rock.size[i % 3] ?? 1);
  return add(RAPIER.ColliderDesc.convexHull(scaled), rock.x, rock.y, rock.z, new Quaternion().setFromEuler(new Euler(...rock.turn)));
}

function climbableRock(collider: RAPIER.Collider, { x, y, z, size }: Rock): Climbable {
  const reach = Math.max(...size) * 0.6 + ROCK_REACH;
  return { collider, solid: true, low: new Vector3(x - reach, y - reach, z - reach), high: new Vector3(x + reach, y + reach, z + reach) };
}

function addLog(add: Add, log: Log): void {
  const turn = new Quaternion().setFromEuler(new Euler(0, log.yaw, Math.PI / 2 + (log.pitch ?? 0), 'YXZ'));
  add(RAPIER.ColliderDesc.cylinder(log.length / 2, log.radius), ...log.position, turn);
}

/** Returns the ground's collider. */
function addColliders(world: RAPIER.World, layout: WorldLayout, stems: Stems | undefined, limbOf: Map<number, Limb>, rocks: Climbable[]): number {
  const add: Add = (shape, x, y, z, turn) => addTo(world, shape, x, y, z, turn);

  const ground = createGroundGeometry(layout.river);
  const { handle: groundHandle } = add(groundShape(ground));

  const climbed = (collider: RAPIER.Collider, solid: boolean, low: Vector3, high: Vector3): void => {
    rocks.push({ collider, solid, low: low.subScalar(ROCK_REACH), high: high.addScalar(ROCK_REACH) });
  };

  const belongs = (collider: RAPIER.Collider, stem: Limb | undefined): void => {
    if (stem?.data.climbable) limbOf.set(collider.handle, stem);
  };
  for (const [i, tree] of layout.trees.entries()) {
    if (layout.river) {
      belongs(addSlender(add, tree), stems?.trees[i]);
      continue;
    }
    // A plain cylinder at the trunk's lower girth: simple and predictable.
    const half = (TRUNK.height / 2) * tree.scale;
    const radius = ((TRUNK.bottom + TRUNK.top) / 2 + 0.05) * tree.scale;
    add(RAPIER.ColliderDesc.cylinder(half, radius), tree.x, tree.y + half - 0.1, tree.z);
  }

  for (const [i, giant] of layout.giants.entries()) addGiant(add, giant, (collider) => belongs(collider, stems?.giants[i]));

  for (const rock of [...layout.rocks, ...layout.riverRocks]) {
    const collider = addRock(add, rock);
    // Small stones on the cliff are climbed over as part of it.
    const onCliff = Math.hypot(rock.x - cliffConfig.x, rock.z - cliffConfig.z) < cliffConfig.reach;
    if (layout.river && (rock.size[1] >= BOULDER_HEIGHT || onCliff)) rocks.push(climbableRock(collider, rock));
  }
  if (layout.river) {
    // Which way each triangle faces is kept, so that inside and outside can be told apart.
    const crag = createCrag().plain;
    const shape = RAPIER.ColliderDesc.trimesh(crag.getAttribute('position').array as Float32Array, crag.getIndex()?.array as Uint32Array, RAPIER.TriMeshFlags.ORIENTED);
    const box = new Box3().setFromBufferAttribute(crag.getAttribute('position') as BufferAttribute);
    climbed(world.createCollider(shape), true, box.min, box.max);
    addCliff(ground, climbed);
  }

  for (const { position, size, pitch } of layout.blocks) {
    add(
      RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2),
      ...position,
      new Quaternion().setFromEuler(new Euler(pitch, 0, 0)),
    );
  }
  for (const log of layout.logs) addLog(add, log);
  for (const x of [-1.9, 1.9]) {
    add(RAPIER.ColliderDesc.cylinder(2.1, 0.15), SWING_FRAME.x + x, 2, SWING_FRAME.z);
  }
  return groundHandle;
}
