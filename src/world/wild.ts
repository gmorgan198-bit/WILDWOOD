import { MathUtils } from 'three';
import { forestConfig } from '../data/forest';
import { worldConfig as config } from '../data/world';
import { type Giant, patches, undergrowth } from './forest';
import { GIANT_HEIGHT } from './giant';
import { groundHeight, type Log, nearCrag, type Rock, seededRandom, type Tree, type WorldLayout } from './layout';
import { nearRiver } from './river';
import { SLIM } from './slim';

const { lerp, smoothstep } = MathUtils;
const { sin, cos } = Math;

export interface Things { giants: Giant[]; trees: Tree[]; rocks: Rock[]; logs: Log[] }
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
    return {
      giants: all<Giant>(config.giants.cell, (ix, iz) => this.giant(ix, iz)),
      trees: all<Tree>(config.slender.cell, (ix, iz) => this.slender(ix, iz)),
      rocks: all<Rock>(config.rocks.cell, (ix, iz) => this.rock(ix, iz)),
      logs: all<Log>(config.logs.cell, (ix, iz) => this.log(ix, iz)),
    };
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
    if (far < from) return false;
    return far > 90 || (!nearRiver(x, z, 3) && !nearCrag(x, z, 1) && this.home.giants.every((giant) => Math.hypot(x - giant.x, z - giant.z) > giant.radius * 2 + room));
  }

  private maybeGiant(ix: number, iz: number): Maybe<Giant> {
    const { cell, gap } = config.giants;
    const { radius: [thin, thick], height: [low, high], margin } = forestConfig.giants;
    return this.once(0, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.12, 0.88, random())) * cell, (iz + lerp(0.12, 0.88, random())) * cell];
      const radius = lerp(thin, thick, random() ** 1.4);
      const [tall, yaw, tint, rank] = [lerp(low, high, random()) / GIANT_HEIGHT, random() * Math.PI * 2, random(), random()];
      if (!this.beyond(x, z, config.home.giants, gap - 1.5) || fromPath(x, z) < forestConfig.trailWidth + radius * 1.9 + margin || openness(x, z) > 0.15) return null;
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
      if (rank > share || !this.beyond(x, z, config.home.rest, 0.8) || fromPath(x, z) < 1.4 || openness(x, z) > 0.4 || !this.clearOfGiants(x, z, 0.8)) return null;
      return { x, y: groundHeight(x, z), z, scale, yaw, tint, rank };
    });
  }

  private rock(ix: number, iz: number): Maybe<Rock> {
    const { cell, share, boulders } = config.rocks;
    return this.once(3, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.1, 0.9, random())) * cell, (iz + lerp(0.1, 0.9, random())) * cell];
      const [rank, big, a, b, c] = [random(), random() < boulders, random(), random(), random()];
      const size: Rock['size'] = big ? [1.9 + a * 1.5, 2 + b * 1.5, 1.9 + c * 1.5] : [0.6 + a, 0.4 + b * 0.6, 0.6 + c];
      const turn: Rock['turn'] = big ? [random() * 0.5, random() * 6, 0] : [random() * 3, random() * 3, random() * 3];
      if (rank > share || !this.beyond(x, z, config.home.rest, 0.8) || fromPath(x, z) < (big ? 2.6 : 1.2) || !this.clearOfGiants(x, z, big ? 1.6 : 0.8)) return null;
      return { x, y: groundHeight(x, z) + (big ? size[1] * 0.12 : 0), z, size, turn, rank };
    });
  }

  private log(ix: number, iz: number): Maybe<Log> {
    const { cell, share, radius: [thin, thick], length: [short, long] } = config.logs;
    return this.once(4, ix, iz, (random) => {
      const [x, z] = [(ix + lerp(0.15, 0.85, random())) * cell, (iz + lerp(0.15, 0.85, random())) * cell];
      const [rank, radius, whole, yaw] = [random(), lerp(thin, thick, random()), lerp(short, long, random()), random() * Math.PI * 2];
      if (rank > share || !this.beyond(x, z, config.home.rest + 6, long / 2)) return null;
      const along = (part: number): [number, number] => [x + cos(yaw) * whole * part, z - sin(yaw) * whole * part];
      for (const part of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const [ax, az] = along(part);
        if (!this.clearOfGiants(ax, az, radius) || this.slenderNear(ax, az, radius + 0.5)) return null;
      }
      // Lies along the slope, resting on whatever is highest under it.
      const [from, to] = [groundHeight(...along(-0.5)), groundHeight(...along(0.5))];
      const y = Math.max((from + to) / 2, groundHeight(x, z)) + radius * 0.72;
      return { x, z, rank, position: [x, y, z], radius, length: whole, yaw, pitch: Math.atan2(to - from, whole) };
    });
  }

  private slenderNear(x: number, z: number, room: number): boolean {
    const { cell } = config.slender;
    const [ix, iz] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let k = 0; k < 9; k++) {
      const tree = this.slender(ix + (k % 3) - 1, iz + Math.floor(k / 3) - 1);
      if (tree && Math.hypot(tree.x - x, tree.z - z) < SLIM.radius * tree.scale + room) return true;
    }
    return false;
  }
}
