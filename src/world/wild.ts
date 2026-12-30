import { MathUtils } from 'three';
import { forestConfig } from '../data/forest';
import { worldConfig as config } from '../data/world';
import { createGreatTree, type GreatTree } from './canopy';
import { type Giant, patches, undergrowth } from './forest';
import { GIANT_HEIGHT } from './giant';
import { groundHeight, type Log, nearCrag, riverGround, type Rock, seededRandom, type Tree, type WorldLayout } from './layout';
import { nearWater } from './river';
import { lakeIn, lakeRocks, nearLake } from './lake';
import type { LimbData } from './limb';
import { SLIM } from './slim';
import type { VineData } from './vine';

const { lerp, smoothstep } = MathUtils;
const { sin, cos } = Math;

/** A great branching tree out in the wilds, and what hangs from it. */
export interface Climber extends GreatTree { readonly limbs: readonly LimbData[]; readonly vines: readonly VineData[] }
export interface Things { giants: Giant[]; trees: Tree[]; rocks: Rock[]; logs: Log[]; climbers: Climber[]; /** Lying in a lake. */ sunken: Rock[] }
/** A ring of them, `radius` from its middle to each. */
export interface Stand { x: number; z: number; radius: number; climbers: Climber[] }
/** What may stand in one small square, before anything gives way to anything else. */
type Maybe<T> = (T & { x: number; z: number; rank: number }) | null;

/** How far out a path is, if its level lines were spaced evenly. The paths are where this is nothing. */
const course = (x: number, z: number): number => sin(x * 0.043 + 1.1 * sin(z * 0.029) + 0.7) + sin(z * 0.047 + 1.3 * sin(x * 0.031) + 2.1);

/** Metres to the nearest of the paths that animals have worn beyond the first wood. */
export function fromPath(x: number, z: number): number {
  const here = course(x, z);
  const steep = Math.hypot(course(x + 0.5, z) - here, course(x, z + 0.5) - here) * 2;
  return Math.abs(here) / Math.max(steep, 0.008);
}

/** 1 in the middle of a clearing, 0 under the trees. */
export function openness(x: number, z: number): number {
  return smoothstep(sin(x * 0.037 + 2 * sin(z * 0.021 + 4)) * sin(z * 0.041 + 1.7 * sin(x * 0.023 + 1)), 0.72, 0.92);
}

/** How far a place belongs to each kind of wood, 0 to 1. What is left over is the old wood of the start. */
export interface Woods { larch: number; stones: number; hollow: number }

export function woodsAt(x: number, z: number): Woods {
  const far = smoothstep(Math.hypot(x, z), config.woods.begin, config.woods.full);
  if (far === 0) return { larch: 0, stones: 0, hollow: 0 };
  const [one, two] = [sin(x * 0.0135 + 1.4 * sin(z * 0.009 + 1)), sin(z * 0.0145 + 1.2 * sin(x * 0.0105 + 2.4) + 0.9)];
  const larch = smoothstep(one, 0.35, 0.6);
  return { larch: larch * far, stones: (1 - larch) * smoothstep(two, 0.3, 0.55) * far, hollow: (1 - larch) * smoothstep(-two, 0.3, 0.55) * far };
}

/** As `undergrowth`, for anywhere in the world. */
export function growth(x: number, z: number): number {
  const wild = smoothstep(Math.hypot(x, z), 62, 78);
  const home = wild < 1 ? undergrowth(x, z) : 0;
  if (wild === 0) return home;
  const { trailWidth } = forestConfig;
  const path = smoothstep(fromPath(x, z) + patches(x * 3, z * 3) * 0.3, trailWidth * 0.8, trailWidth * 2.6);
  return lerp(home, path * (1 - 0.7 * openness(x, z)), wild);
}

/** Plans the land beyond the first wood, one small square at a time and in any order. */
export class Wilds {
  private readonly known = new Map<string, unknown>();

  constructor(private readonly home: WorldLayout) {}

  /** Everything whose middle is in a rectangle. */
  within(left: number, back: number, right: number, front: number): Things {
    const all = <T>(cell: number, at: (ix: number, iz: number) => Maybe<T>): T[] => {
      const found: T[] = [];
      for (let iz = Math.floor(back / cell); iz * cell < front; iz++) {
        for (let ix = Math.floor(left / cell); ix * cell < right; ix++) {
          const thing = at(ix, iz);
          if (thing && thing.x >= left && thing.x < right && thing.z >= back && thing.z < front) found.push(thing);
        }
      }
      return found;
    };
    const lake = lakeIn(left, back, right, front);
    return {
      sunken: lake ? lakeRocks(lake, seededRandom(Math.round(lake.x * 31 + lake.z)), groundHeight).filter(({ x, z }) => x >= left && x < right && z >= back && z < front) : [],
      giants: all<Giant>(config.giants.cell, (ix, iz) => this.giant(ix, iz)),
      trees: [...all<Tree>(config.slender.cell, (ix, iz) => this.slender(ix, iz)), ...all<Tree>(config.larches.cell, (ix, iz) => this.larch(ix, iz))],
      rocks: [...all<Rock>(config.rocks.cell, (ix, iz) => this.rock(ix, iz)), ...all<Rock>(config.stones.cell, (ix, iz) => this.stone(ix, iz))],
      logs: all<Log>(config.logs.cell, (ix, iz) => this.log(ix, iz)),
      climbers: this.standsNear(left, back, right, front).flatMap(({ climbers }) => climbers.filter(({ x, z }) => x >= left && x < right && z >= back && z < front)),
    };
  }

  /** Every stand that reaches into a rectangle. */
  standsNear(left: number, back: number, right: number, front: number): Stand[] {
    const { cell } = config.stands;
    const found: Stand[] = [];
    for (let iz = Math.floor((back - 20) / cell); iz * cell < front + 20; iz++) {
      for (let ix = Math.floor((left - 20) / cell); ix * cell < right + 20; ix++) {
        const stand = this.stand(ix, iz);
        if (stand && stand.x + 20 > left && stand.x - 20 < right && stand.z + 20 > back && stand.z - 20 < front) found.push(stand);
      }
    }
    return found;
  }

  /** Chosen by the land as it was before the lakes, or their level shores would draw the rings to them. */
  private stand(ix: number, iz: number): Stand | null {
    const { cell, tries, from, trees: [few, many], apart, uneven, radius, height } = config.stands;
    return this.once(5, ix, iz, (random) => {
      let best: { x: number; z: number; out: number; feet: { x: number; z: number }[] } | null = null;
      let least: number = uneven;
      for (let i = 0; i < tries; i++) {
        const [x, z] = [(ix + lerp(0.25, 0.75, random())) * cell, (iz + lerp(0.25, 0.75, random())) * cell];
        const [count, turn] = [Math.floor(lerp(few, many + 1, random() * 0.999)), random() * 7];
        const out = apart / 2 / sin(Math.PI / count);
        if (Math.hypot(x, z) < from + out) continue;
        const feet = Array.from({ length: count }, (_, k) => {
          const angle = turn + (k / count) * Math.PI * 2;
          return { x: x + sin(angle) * out, z: z + cos(angle) * out };
        });
        if (feet.some((foot) => fromPath(foot.x, foot.z) < 2.6)) continue;
        const high = feet.map((foot) => riverGround(foot.x, foot.z));
        const step = Math.max(...high.map((y, k) => Math.abs(y - (high[(k + 1) % count] as number))));
        if (step >= least) continue;
        least = step;
        best = { x, z, out, feet };
      }
      if (!best) return null;
      const { x, z, out, feet } = best;
      const climbers = feet.map((foot, k): Climber => {
        const [next, last] = [feet[(k + 1) % feet.length], feet[(k + feet.length - 1) % feet.length]] as [typeof foot, typeof foot];
        const name = `Wild${ix}_${iz}_${k}`;
        const [low, high, top] = [5.1 + random() * 0.8, 8.7 + random() * 0.9, 11.8 + (k % 3) * 1.1];
        const tree: GreatTree = {
          name, ...foot, radius: lerp(...radius, random()), height: lerp(...height, random()),
          // On to the next tree, higher up back to the last one, and highest out over the middle of the ring.
          boughs: [
            { to: [next.x, next.z], up: low, long: 5.9 }, { to: [last.x, last.z], up: high, long: 6.2 }, { to: [x, z], up: top, long: Math.min(7.4, out - 2.4) },
          ],
        };
        // From where a vine hangs down to the ground under it.
        const drop = (to: { x: number; z: number }, up: number, along: number): number => {
          const far = Math.hypot(to.x - foot.x, to.z - foot.z);
          return riverGround(foot.x, foot.z) + up - riverGround(foot.x + ((to.x - foot.x) / far) * along, foot.z + ((to.z - foot.z) / far) * along);
        };
        return {
          ...tree, limbs: createGreatTree(tree, riverGround),
          vines: [
            ...(k % 2 === 0 ? [{ limb: `${name} branch 3`, at: 0.88, length: drop({ x, z }, top, 5.8) - 4.4 }] : []),
            // One hangs low enough to be jumped for from the ground.
            ...(k === 1 ? [{ limb: `${name} branch 2`, at: 0.86, length: drop(last, high, 5.3) - 1.2 }] : []),
          ],
        };
      });
      return { x, z, radius: out, climbers };
    });
  }

  /** Whether a place is well outside every stand, which are kept open to jump and glide about in. */
  private clearOfStands(x: number, z: number, room: number): boolean {
    return this.standsNear(x, z, x, z).every((stand) => Math.hypot(stand.x - x, stand.z - z) > stand.radius + room);
  }

  /** Remembers what has been worked out, as each square is asked about by its neighbours too. */
  private once<T>(kind: number, ix: number, iz: number, make: (random: () => number) => T): T {
    const key = `${kind},${ix},${iz}`;
    if (this.known.has(key)) return this.known.get(key) as T;
    if (this.known.size > 20000) this.known.clear();
    const made = make(seededRandom(Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(kind + 1, 83492791)));
    this.known.set(key, made);
    return made;
  }

  /** Whether a place is beyond the first wood, and clear of what already stands at its edge. */
  private beyond(x: number, z: number, from: number, room: number): boolean {
    const far = Math.hypot(x, z);
    if (far < from || nearLake(x, z, room + 0.6)) return false;
    return far > 90 || (!nearWater(x, z, 3) && !nearCrag(x, z, 1) && this.home.giants.every((giant) => Math.hypot(x - giant.x, z - giant.z) > giant.radius * 2 + room));
  }

  private maybeGiant(ix: number, iz: number): Maybe<Giant> {
    const { cell, gap } = config.giants;
    const { radius: [thin, thick], height: [low, high], margin } = forestConfig.giants;
    return this.once(0, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.12, 0.88, random())) * cell, (iz + lerp(0.12, 0.88, random())) * cell];
      const { larch, stones, hollow } = woodsAt(x, z);
      // The oldest and widest stand in the hollows.
      const radius = lerp(lerp(thin, thick, random() ** 1.4), 1.6, hollow * 0.6);
      const [tall, yaw, tint, rank] = [lerp(low, high, random()) / GIANT_HEIGHT, random() * Math.PI * 2, random(), random()];
      if (!this.beyond(x, z, config.home.giants, gap - 1.5) || fromPath(x, z) < forestConfig.trailWidth + radius * 1.9 + margin || openness(x, z) > 0.15) return null;
      if (random() < larch * 0.9 + stones * 0.45 || !this.clearOfStands(x, z, config.stands.clear + radius)) return null;
      let y = Infinity;
      for (let k = 0; k < 8; k++) y = Math.min(y, groundHeight(x + sin(k * 0.785) * radius, z + cos(k * 0.785) * radius));
      return { x, y, z, radius, tall, yaw, tint, rank };
    });
  }

  /** Where two would crowd each other, the one of lower rank gives way. */
  private giant(ix: number, iz: number): Maybe<Giant> {
    return this.once(1, ix, iz, () => {
      const one = this.maybeGiant(ix, iz);
      if (!one) return null;
      for (let k = 0; k < 9; k++) {
        const other = k === 4 ? null : this.maybeGiant(ix + (k % 3) - 1, iz + Math.floor(k / 3) - 1);
        if (other && other.rank > one.rank && Math.hypot(other.x - one.x, other.z - one.z) < config.giants.gap) return null;
      }
      return one;
    });
  }

  private clearOfGiants(x: number, z: number, room: number): boolean {
    const { cell } = config.giants;
    const [ix, iz] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let k = 0; k < 9; k++) {
      const giant = this.giant(ix + (k % 3) - 1, iz + Math.floor(k / 3) - 1);
      if (giant && Math.hypot(giant.x - x, giant.z - z) < giant.radius * 2 + room) return false;
    }
    return true;
  }

  private slender(ix: number, iz: number): Maybe<Tree> {
    const { cell, share } = config.slender;
    return this.once(2, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.15, 0.85, random())) * cell, (iz + lerp(0.15, 0.85, random())) * cell];
      const [scale, yaw, tint, rank] = [0.75 + random() * 0.7, random() * Math.PI * 2, random(), random()];
      const { larch, hollow } = woodsAt(x, z);
      if (rank > share * (1 - larch) * (1 - hollow * 0.6) || !this.beyond(x, z, config.home.rest, 0.8) || !this.roomForSlender(x, z)) return null;
      return { x, y: groundHeight(x, z), z, scale, yaw, tint, rank };
    });
  }

  private roomForSlender(x: number, z: number): boolean {
    return !nearLake(x, z, 1.4) && fromPath(x, z) >= 1.4 && openness(x, z) <= 0.4 && this.clearOfGiants(x, z, 0.8) && this.clearOfStands(x, z, 3.5);
  }

  private larch(ix: number, iz: number): Maybe<Tree> {
    const { cell, share } = config.larches;
    return this.once(6, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.2, 0.8, random())) * cell, (iz + lerp(0.2, 0.8, random())) * cell];
      const { larch } = woodsAt(x, z);
      const [scale, yaw, tint, rank] = [0.85 + random() * 0.7, random() * Math.PI * 2, random(), random()];
      if (rank > share * larch || !this.roomForSlender(x, z) || this.slenderNear(x, z, 1.4)) return null;
      return { x, y: groundHeight(x, z), z, scale, yaw, tint, rank, larch: true };
    });
  }

  private rock(ix: number, iz: number): Maybe<Rock> {
    return this.once(3, ix, iz, (random) => this.maybeRock(ix, iz, random, config.rocks, () => 1));
  }

  /** The many more where the wood is stony. */
  private stone(ix: number, iz: number): Maybe<Rock> {
    return this.once(7, ix, iz, (random) => this.maybeRock(ix, iz, random, config.stones, (x, z) => woodsAt(x, z).stones));
  }

  private maybeRock(ix: number, iz: number, random: () => number, { cell, share, boulders }: { cell: number; share: number; boulders: number }, here: (x: number, z: number) => number): Maybe<Rock> {
    const [x, z] = [(ix + lerp(0.1, 0.9, random())) * cell, (iz + lerp(0.1, 0.9, random())) * cell];
    const often = here(x, z);
    const [rank, big, a, b, c] = [random(), random() < boulders, random(), random(), random()];
    const size: Rock['size'] = big ? [1.9 + a * 1.5, 2 + b * 1.5, 1.9 + c * 1.5] : [0.6 + a, 0.4 + b * 0.6, 0.6 + c];
    const turn: Rock['turn'] = big ? [random() * 0.5, random() * 6, 0] : [random() * 3, random() * 3, random() * 3];
    if (rank > share * often || (big && !this.clearOfStands(x, z, 3)) || !this.beyond(x, z, config.home.rest, 0.8) || fromPath(x, z) < (big ? 2.6 : 1.2) || !this.clearOfGiants(x, z, big ? 1.6 : 0.8)) return null;
    return { x, y: groundHeight(x, z) + (big ? size[1] * 0.12 : 0), z, size, turn, rank };
  }

  private log(ix: number, iz: number): Maybe<Log> {
    const { cell, share, radius: [thin, thick], length: [short, long] } = config.logs;
    return this.once(4, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.15, 0.85, random())) * cell, (iz + lerp(0.15, 0.85, random())) * cell];
      const [rank, radius, whole, yaw] = [random(), lerp(thin, thick, random()), lerp(short, long, random()), random() * Math.PI * 2];
      if (rank > share || !this.beyond(x, z, config.home.rest + 6, long / 2) || !this.clearOfStands(x, z, whole / 2 + 2)) return null;
      const along = (part: number): [number, number] => [x + cos(yaw) * whole * part, z - sin(yaw) * whole * part];
      for (const part of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const [ax, az] = along(part);
        if (!this.clearOfGiants(ax, az, radius) || this.slenderNear(ax, az, radius + 0.5) || this.larchNear(ax, az, radius + 0.5)) return null;
      }
      // Lies along the slope, resting on whatever is highest under it.
      const [from, to] = [groundHeight(...along(-0.5)), groundHeight(...along(0.5))];
      const y = Math.max((from + to) / 2, groundHeight(x, z)) + radius * 0.72;
      return { x, z, rank, position: [x, y, z], radius, length: whole, yaw, pitch: Math.atan2(to - from, whole) };
    });
  }

  private slenderNear(x: number, z: number, room: number): boolean {
    return this.treeNear(x, z, room, config.slender.cell, (ix, iz) => this.slender(ix, iz));
  }

  private larchNear(x: number, z: number, room: number): boolean {
    return this.treeNear(x, z, room, config.larches.cell, (ix, iz) => this.larch(ix, iz));
  }

  private treeNear(x: number, z: number, room: number, cell: number, at: (ix: number, iz: number) => Maybe<Tree>): boolean {
    const [ix, iz] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let k = 0; k < 9; k++) {
      const tree = at(ix + (k % 3) - 1, iz + Math.floor(k / 3) - 1);
      if (tree && Math.hypot(tree.x - x, tree.z - z) < SLIM.radius * tree.scale + room) return true;
    }
    return false;
  }
}
