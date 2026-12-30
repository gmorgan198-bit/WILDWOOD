import { Color, Group, MathUtils, type Material, Mesh } from 'three';
import { forestConfig, qualityLevels, type Quality } from '../../data/forest';
import { worldConfig } from '../../data/world';
import { patches } from '../../world/forest';
import { createLimbGeometry, createPieceGeometry } from '../../world/geometry';
import { GROUND_SIZE, seededRandom } from '../../world/layout';
import { Limb, limbPoint } from '../../world/limb';
import { nearWater } from '../../world/river';
import type { Layer } from '../../world/stream';
import { type Climber, growth, type Things, type Wilds, woodsAt } from '../../world/wild';
import type { GroundMaps } from './groundMaps';
import { barkTint, climberCrown, giantCrown, giantTrunk, larchCrown, mossOn, place, plant, rockOf, rootsOnSlope, slimCrown, slimTrunk, type Taken, takenBy } from './planting';
import { type PlantKind, plantKinds } from './plantKinds';
import type { Planted, Scatter } from './scatter';
import type { ShadeMap } from './shadeMap';
import { fallenLogs } from './shapes';

const { piece: PIECE, reach } = worldConfig;
const { lerp } = MathUtils;
/** Radius in which the first wood's plants were sown, and the share that crowd round great trees. */
const SOWN = 61;
const HOSTED = 0.4;
/** Plants are sown in squares this wide. */
const PART = PIECE / 2;

/** One of the kinds drawn in more than one shape, by how far off they are. */
export type Shapes = readonly Scatter[];
export type Kinds = Record<'giantTrunks' | 'giantCrowns' | 'roots' | 'slimTrunks' | 'slimCrowns' | 'larchCrowns' | 'climberCrowns' | 'sprays' | 'curtains' | 'rocks' | 'moss' | keyof typeof plantKinds, Shapes>;

/** What is drawn of the land beyond the first wood. It joins the same draws as what grows in the wood. */
export class WildForest {
  readonly node = new Group();
  readonly layers: readonly Layer[];
  private readonly land: Layer = { reach: reach.land, urgent: 40, build: (ix, iz) => this.buildLand(ix, iz) };
  private readonly maps: Layer = { reach: reach.land + 12, urgent: 40, build: (ix, iz) => this.ground.build(ix, iz) };
  private readonly plants: Layer = { reach: 0, urgent: 6, build: (ix, iz) => this.buildPlants(ix, iz, ['ferns', 'shrubs', 'sorrel'], false) };
  private readonly rich: Layer = { reach: -1, urgent: 6, build: (ix, iz) => this.buildPlants(ix, iz, ['moreFerns'], false) };
  private readonly close: Layer = { reach: -1, urgent: 10, build: (ix, iz) => this.buildPlants(ix, iz, ['grass'], true) };

  constructor(private readonly wilds: Wilds, private readonly kinds: Kinds, private readonly shade: ShadeMap, private readonly ground: GroundMaps, private readonly floor: Material, private readonly bark: Material, private readonly climbed: Material) {
    this.layers = [this.land, this.maps, this.plants, this.rich, this.close];
  }

  /** Makes only what the setting shows. */
  setQuality(quality: Quality): void {
    const { plantReach, finish, detail } = qualityLevels[quality];
    this.plants.reach = plantReach + reach.plants;
    this.rich.reach = finish ? plantReach + reach.plants : -1;
    this.close.reach = finish ? 15 * detail + reach.plants : -1;
  }

  private things(ix: number, iz: number): Things {
    return this.wilds.within(ix * PIECE, iz * PIECE, (ix + 1) * PIECE, (iz + 1) * PIECE);
  }

  private *buildLand(ix: number, iz: number): Generator<void, () => void> {
    const things = this.things(ix, iz);
    yield;
    const { giants, trees, rocks, logs, climbers } = things;
    const undo: (() => void)[] = [];
    const add = (shapes: Shapes, planted: readonly Planted[]): void => {
      for (const shape of shapes) undo.push(shape.add(planted));
    };
    const mesh = (geometry: Mesh['geometry'], material: Material, casts: boolean): void => {
      const made = new Mesh(geometry, material);
      made.castShadow = casts;
      made.receiveShadow = true;
      made.matrixAutoUpdate = false;
      this.node.add(made);
      undo.push(() => {
        made.removeFromParent();
        geometry.dispose();
      });
    };
    const half = GROUND_SIZE / PIECE / 2;
    if (ix < -half || ix >= half || iz < -half || iz >= half) mesh(createPieceGeometry(ix, iz), this.floor, false);
    yield;
    const { kinds } = this;
    add(kinds.giantTrunks, giants.map(giantTrunk));
    add(kinds.giantCrowns, giants.map(giantCrown));
    add(kinds.roots, [
      ...giants.map(({ x, z, radius, tall, yaw, tint }) => rootsOnSlope(x, z, yaw, [radius, tall, radius], radius * 2.4, barkTint(tint))),
      ...trees.map(({ x, z, scale }) => rootsOnSlope(x, z, x * 7 + z, [0.27 * scale, 0.27 * scale, 0.27 * scale], 0.7 * scale, barkTint(0.5))),
      ...climbers.map(({ x, z, radius }) => rootsOnSlope(x, z, x * 7 + z, [radius * 1.35, radius * 1.35, radius * 1.35], radius * 2.6, barkTint(0.5))),
    ]);
    add(kinds.slimTrunks, trees.map(slimTrunk));
    add(kinds.slimCrowns, trees.filter(({ larch }) => !larch).map(slimCrown));
    add(kinds.larchCrowns, trees.filter(({ larch }) => larch).map(larchCrown));
    add(kinds.climberCrowns, climbers.map(climberCrown));
    add(kinds.rocks, rocks.map(rockOf));
    undo.push(this.shade.add(giants, trees, climbers.flatMap(({ limbs }) => limbs)));
    yield;
    for (const climber of climbers) {
      const limbs = climber.limbs.map((limb) => new Limb(limb));
      yield;
      mesh(createLimbGeometry(limbs), this.climbed, true);
      yield;
      const { sprays, curtains } = leavesOf(climber, limbs);
      add(kinds.sprays, sprays);
      add(kinds.curtains, curtains);
      yield;
    }
    if (logs.length) mesh(fallenLogs(logs), this.bark, true);
    return () => {
      for (const each of undo) each();
    };
  }

  /** As the first wood is sown: more where growth is thick, in drifts, and many round the feet of great trees. */
  private *buildPlants(ix: number, iz: number, names: readonly (keyof typeof plantKinds)[], moss: boolean): Generator<void, () => void> {
    const [left, back] = [ix * PIECE, iz * PIECE];
    const undo: (() => void)[] = [];
    const things = this.things(ix, iz);
    if (Math.hypot(Math.max(Math.abs(left), Math.abs(left + PIECE)), Math.max(Math.abs(back), Math.abs(back + PIECE))) > SOWN) {
      const beside = this.wilds.within(left - 4, back - 4, left + PIECE + 4, back + PIECE + 4);
      const { trees, rocks, logs } = takenBy(beside);
      const taken = [...trees, ...rocks, ...logs, ...beside.climbers.map(({ x, z, radius }) => ({ x, z, r: radius * 1.6 }))];
      for (const [n, name] of names.entries()) {
        const kind: PlantKind = plantKinds[name];
        const random = seededRandom(Math.imul(ix, 40503) ^ Math.imul(iz, 65599) ^ Math.imul(kind.salt + 1, 7919) ^ n);
        // A quarter at a time, so that no one step is long.
        for (let quarter = 0; quarter < 4; quarter++) {
          const planted = yield* this.sow(kind, left + (quarter % 2) * PART, back + (quarter >> 1) * PART, things, taken, random);
          for (const shape of this.kinds[name]) {
            undo.push(shape.add(planted));
            yield;
          }
        }
      }
      if (moss) {
        const random = seededRandom(Math.imul(ix, 92821) ^ Math.imul(iz, 68917));
        for (const giant of things.giants) {
          const tufts = mossOn(giant, random);
          for (const shape of this.kinds.moss) undo.push(shape.add(tufts));
          yield;
        }
      }
    }
    return () => {
      for (const each of undo) each();
    };
  }

  private *sow({ count, thickest, least, salt, size, light, among }: PlantKind, left: number, back: number, things: Things, taken: readonly Taken[], random: () => number): Generator<void, Planted[]> {
    const giants = things.giants.filter(({ x, z }) => x >= left && x < left + PART && z >= back && z < back + PART);
    const open = (count * (1 - HOSTED) * PART ** 2) / (Math.PI * SOWN ** 2);
    const hosted = (giants.length * count * HOSTED) / forestConfig.giants.count;
    const found: Planted[] = [];
    // Only what can be in the way here. Plants stray at most 6 m out of it, round great trees.
    const close = taken.filter(({ x, z, r }) => x + r > left - 6 && x - r < left + PART + 6 && z + r > back - 6 && z - r < back + PART + 6);
    for (let tries = 0; tries < (open + hosted) * 1.7; tries++) {
      if (tries % 200 === 199) yield;
      const host = random() * (open + hosted) < hosted ? giants[Math.floor(random() * giants.length)] : undefined;
      let [x, z] = [left + random() * PART, back + random() * PART];
      if (host) {
        const [far, angle] = [host.radius * 1.7 + random() * 2.6, random() * Math.PI * 2];
        [x, z] = [host.x + Math.cos(angle) * far, host.z + Math.sin(angle) * far];
      }
      if (Math.hypot(x, z) < SOWN) continue;
      const here = growth(x, z);
      const drift = MathUtils.smoothstep(patches(x + salt, z - salt * 0.7), -0.7, 0.5);
      const { larch, stones, hollow } = woodsAt(x, z);
      const more = 1 + larch * (among[0] - 1) + stones * (among[1] - 1) + hollow * (among[2] - 1);
      if (here < least || random() > Math.max(here, least * 3) * lerp(0.3, 1, drift) * thickest * more || nearWater(x, z, 0.5)) continue;
      if (close.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.r)) continue;
      found.push(plant(random, x, z, here, size, light));
    }
    return found;
  }
}

/** Leafy twigs low on the flanks of a great tree's branches and at their ends, and moss that hangs from those without vines. */
function leavesOf({ x, z, vines }: Climber, limbs: readonly Limb[]): { sprays: Planted[]; curtains: Planted[] } {
  const random = seededRandom(Math.imul(Math.round(x * 10), 7331) ^ Math.round(z * 10));
  const at = limbPoint();
  const [sprays, curtains]: [Planted[], Planted[]] = [[], []];
  const spray = (px: number, py: number, pz: number, size: number): void => {
    sprays.push({ matrix: place(px, py, pz, random() * 7, size, size, size), colour: new Color().setHSL(lerp(0.2, 0.27, random()), 0.16, lerp(0.75, 0.98, random())) });
  };
  for (const limb of limbs) {
    if (limb.data.kind === 'trunk') continue;
    for (let along = limb.length * 0.35; along < limb.length * 0.8; along += 0.32) {
      const { centre, axis, radius } = limb.at(along, at);
      const side = random() < 0.5 ? 1 : -1;
      spray(centre.x + axis.z * side * (radius + 0.22), centre.y - radius - lerp(0.12, 0.4, random()), centre.z - axis.x * side * (radius + 0.22), lerp(0.8, 1.3, random()));
    }
    const from = limb.length * 0.8;
    for (let i = Math.round((limb.length - from) * 24) + 10; i > 0; i--) {
      const { centre } = limb.at(lerp(from, limb.length, random()), at);
      spray(centre.x + (random() - 0.5) * 0.5, centre.y + (random() - 0.35) * 0.35, centre.z + (random() - 0.5) * 0.5, lerp(0.8, 1.4, random()));
    }
    if (vines.some((vine) => vine.limb === limb.data.name)) continue;
    const { centre, axis, radius } = limb.at(limb.length * 0.93, at);
    curtains.push({ matrix: place(centre.x, centre.y - radius, centre.z, Math.atan2(axis.x, axis.z) + Math.PI / 2, 0.7, lerp(0.4, 0.75, random()), 0.7) });
  }
  return { sprays, curtains };
}
