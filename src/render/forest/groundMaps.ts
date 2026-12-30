import {
  ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, MathUtils, RedFormat, RGBAFormat, UnsignedByteType, type Vector2,
} from 'three';
import { LOWER } from '../../data/river';
import { lakeAt } from '../../world/lake';
import { worldConfig } from '../../data/world';
import { GROUND_SIZE, groundHeight, type WorldLayout } from '../../world/layout';
import { nearWater } from '../../world/river';
import { growth, woodsAt, type Things, type Wilds } from '../../world/wild';

const { piece: PIECE } = worldConfig;
/** Pieces across the first wood, and the first of them. */
const HOME = GROUND_SIZE / PIECE;
/** Dots across each picture. */
const FLOOR = 384;
const HEIGHTS = 256;
/** What darkens the floor round it reaches no further than this. */
const SHELTER = 5;
/** Rows painted at a time. Those by the river and in the first wood take longest. */
const ROWS = 4;

type Texels = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;

/** A picture of the ground round the creature, put together from one picture of each piece. */
class Mosaic<T extends Texels> {
  private readonly tiles = new Map<string, T>();
  /** Dots across a piece. */
  private readonly across: number;
  private readonly size: number;
  stale = true;

  constructor(readonly texture: DataTexture, private readonly all: T, private readonly parts: number, private readonly blank: readonly number[]) {
    this.size = texture.image.width;
    this.across = this.size / HOME;
    texture.magFilter = texture.minFilter = LinearFilter;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  }

  /** The first wood, painted whole, is cut up like the rest. */
  addHome(whole: T): void {
    const { across, size, parts } = this;
    for (let iz = 0; iz < HOME; iz++) {
      for (let ix = 0; ix < HOME; ix++) {
        const tile = whole.slice(0, across * across * parts) as T;
        for (let row = 0; row < across; row++) {
          const from = ((iz * across + row) * size + ix * across) * parts;
          tile.set(whole.subarray(from, from + across * parts), row * across * parts);
        }
        this.tiles.set(`${ix - HOME / 2},${iz - HOME / 2}`, tile);
      }
    }
  }

  put(ix: number, iz: number, tile: T): void {
    this.tiles.set(`${ix},${iz}`, tile);
    this.stale = true;
  }

  drop(ix: number, iz: number): void {
    this.tiles.delete(`${ix},${iz}`);
  }

  /** Puts the picture together round a place, which must be a whole number of dots from the start. */
  draw(x: number, z: number): void {
    const { across, size, parts, all, blank } = this;
    const [left, back] = [x, z].map((at) => Math.round((at / GROUND_SIZE - 0.5) * size)) as [number, number];
    for (let row = 0; row < size; row++) {
      const iz = Math.floor((back + row) / across);
      const inside = back + row - iz * across;
      for (let column = 0; column < size;) {
        const ix = Math.floor((left + column) / across);
        const first = left + column - ix * across;
        const wide = Math.min(across - first, size - column);
        const tile = this.tiles.get(`${ix},${iz}`);
        const to = (row * size + column) * parts;
        if (tile) all.set(tile.subarray((inside * across + first) * parts, (inside * across + first + wide) * parts), to);
        else for (let i = 0; i < wide * parts; i++) all[to + i] = blank[i % parts] as number;
        column += wide;
      }
    }
    this.texture.needsUpdate = true;
    this.stale = false;
  }
}

/** Growth and shelter on the forest floor, and its height, for shaders to look up round `middle`. */
export class GroundMaps {
  private readonly floor: Mosaic<Uint8Array<ArrayBuffer>>;
  private readonly heights: Mosaic<Uint16Array<ArrayBuffer>>;

  constructor(layout: WorldLayout, private readonly wilds: Wilds, private readonly middle: Vector2) {
    const floor = new Uint8Array(FLOOR * FLOOR * 4);
    this.floor = new Mosaic(new DataTexture(floor, FLOOR, FLOOR, RGBAFormat, UnsignedByteType), floor, 4, [200, 255, 0, 255]);
    const heights = new Uint16Array(HEIGHTS * HEIGHTS);
    this.heights = new Mosaic(new DataTexture(heights, HEIGHTS, HEIGHTS, RedFormat, HalfFloatType), heights, 1, [0]);
    const half = GROUND_SIZE / 2;
    const [near, edge] = [layout, wilds.within(-half - SHELTER, -half - SHELTER, half + SHELTER, half + SHELTER)];
    const whole = paintFloor({
      giants: [...near.giants, ...edge.giants], trees: [...near.trees, ...edge.trees], rocks: [...near.rocks, ...edge.rocks], logs: [...near.logs, ...edge.logs], climbers: edge.climbers, sunken: [],
    }, -half, -half, FLOOR, near.limbs);
    this.floor.addHome(allOf(whole));
    this.heights.addHome(allOf(paintHeights(-half, -half, HEIGHTS)));
    this.draw();
  }

  get floorPicture(): DataTexture {
    return this.floor.texture;
  }

  get heightPicture(): DataTexture {
    return this.heights.texture;
  }

  get stale(): boolean {
    return this.floor.stale;
  }

  draw(): void {
    this.floor.draw(this.middle.x, this.middle.y);
    this.heights.draw(this.middle.x, this.middle.y);
  }

  *build(ix: number, iz: number): Generator<void, () => void> {
    const [x, z] = [ix * PIECE, iz * PIECE];
    const things = this.wilds.within(x - SHELTER, z - SHELTER, x + PIECE + SHELTER, z + PIECE + SHELTER);
    yield;
    const floor = yield* paintFloor(things, x, z, FLOOR / HOME);
    yield;
    const heights = yield* paintHeights(x, z, HEIGHTS / HOME);
    this.heights.put(ix, iz, heights);
    this.floor.put(ix, iz, floor);
    return () => {
      this.floor.drop(ix, iz);
      this.heights.drop(ix, iz);
    };
  }
}

/** Paints it all at once. */
function allOf<T>(work: Generator<void, T>): T {
  for (;;) {
    const next = work.next();
    if (next.done) return next.value;
  }
}

/** Where things grow, in red, what is sheltered from the sky, in green, and golden needles, in blue, so shaders know the floor. */
function* paintFloor({ giants, trees, rocks, logs, climbers }: Things, left: number, back: number, size: number, limbs: WorldLayout['limbs'] = []): Generator<void, Uint8Array<ArrayBuffer>> {
  const data = new Uint8Array(size * size * 4);
  const shelter = new Float32Array(size * size).fill(1);
  const texel = GROUND_SIZE / FLOOR;
  const shade = (x: number, z: number, inner: number, outer: number, dark: number): void => {
    const [cx, cz, r] = [(x - left) / texel - 0.5, (z - back) / texel - 0.5, outer / texel];
    for (let iz = Math.max(Math.ceil(cz - r), 0); iz <= Math.min(cz + r, size - 1); iz++) {
      for (let ix = Math.max(Math.ceil(cx - r), 0); ix <= Math.min(cx + r, size - 1); ix++) {
        const far = Math.hypot(ix - cx, iz - cz) * texel;
        shelter[iz * size + ix] = (shelter[iz * size + ix] as number) * MathUtils.lerp(dark, 1, MathUtils.smoothstep(far, inner, outer));
      }
    }
  };
  for (const { x, z, radius } of giants) shade(x, z, radius * 1.3, radius * 1.3 + 2.2, 0.3);
  for (const { x, z, scale } of trees) shade(x, z, 0.2 * scale, 1.1 * scale, 0.5);
  for (const { kind, points: [foot] } of [...limbs, ...climbers.flatMap((tree) => tree.limbs)]) if (kind === 'trunk' && foot) shade(foot[0], foot[2], foot[3] * 0.75, foot[3] + 1.2, 0.4);
  for (const { x, z, size: [w, , d] } of rocks) shade(x, z, w * 0.3, (w + d) * 0.55, 0.45);
  for (const { position: [x, , z], length, radius, yaw } of logs) {
    for (let k = -0.5; k <= 0.5; k += 0.1) shade(x + Math.cos(yaw) * length * k, z - Math.sin(yaw) * length * k, radius * 0.6, radius * 2, 0.86);
  }
  for (let iz = 0; iz < size; iz++) {
    if (iz % ROWS === 0) yield;
    for (let ix = 0; ix < size; ix++) {
      const i = iz * size + ix;
      const [x, z] = [left + (ix + 0.5) * texel, back + (iz + 0.5) * texel];
      data[i * 4] = growth(x, z) * 255;
      data[i * 4 + 1] = (shelter[i] as number) * 255;
      data[i * 4 + 2] = woodsAt(x, z).larch * 255;
      data[i * 4 + 3] = 255;
    }
  }
  return data;
}

/** Height of the ground, or of the water over it, for things to land on. */
function* paintHeights(left: number, back: number, size: number): Generator<void, Uint16Array<ArrayBuffer>> {
  const data = new Uint16Array(size * size);
  const texel = GROUND_SIZE / HEIGHTS;
  for (let j = 0; j < size; j++) {
    if (j % ROWS === 0) yield;
    for (let i = 0; i < size; i++) {
      const [x, z] = [left + (i + 0.5) * texel, back + (j + 0.5) * texel];
      const ground = groundHeight(x, z);
      data[j * size + i] = DataUtils.toHalfFloat(nearWater(x, z, 0) ? Math.max(ground, lakeAt(x, z, 0)?.lake.level ?? LOWER) : ground);
    }
  }
  return data;
}
