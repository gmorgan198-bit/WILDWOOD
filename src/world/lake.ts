import { MathUtils } from 'three';
import { type LakeData, lakeConfig as config, LAKES } from '../data/lakes';
import type { Rock } from './layout';

const { lerp, smoothstep, clamp } = MathUtils;
const { sin, cos } = Math;

/** How far out the shore ever wanders, as a share of the radius. */
const WANDER = 1.17;
const EDGE = config.bank + config.fade;

export interface LakePlace { lake: LakeData; /** Metres past the water's edge, negative in the water. */ beyond: number; /** On or beside its island. */ island: boolean }
const place = {} as LakePlace;

/** Metres past the shore of one lake, negative in its water. */
function beyondShore(lake: LakeData, x: number, z: number, out: LakePlace): LakePlace {
  const [dx, dz] = [x - lake.x, z - lake.z];
  const [a, s] = [Math.atan2(dx, dz), lake.seed];
  out.lake = lake;
  out.beyond = Math.hypot(dx, dz) - lake.radius * (1 + 0.09 * sin(a * 2 + s) + 0.05 * sin(a * 3 + s * 2.3) + 0.03 * sin(a * 7 + s * 5));
  out.island = false;
  const { island } = lake;
  if (island) {
    const [ix, iz] = [x - island.x, z - island.z];
    const turn = Math.atan2(ix, iz);
    const within = island.radius * (1 + 0.13 * sin(turn * 2 + s) + 0.06 * sin(turn * 5)) - Math.hypot(ix, iz);
    if (within > out.beyond) {
      out.beyond = within;
      out.island = true;
    }
  }
  return out;
}

/** The lake whose water, bank or island this is, if any. The result is reused by the next call. */
export function lakeAt(x: number, z: number, margin: number = EDGE): LakePlace | null {
  for (const lake of LAKES) {
    const far = lake.radius * WANDER + margin;
    if (Math.abs(x - lake.x) > far || Math.abs(z - lake.z) > far) continue;
    const at = beyondShore(lake, x, z, place);
    return at.beyond < margin ? at : null;
  }
  return null;
}

/** Depth of the bed this far out from the shore. */
function bedAt({ depth, shelf }: LakeData, x: number, z: number, out: number): number {
  const { shallows, edge } = config;
  const near = shallows.depth * (1 - Math.exp((-out * edge) / shallows.depth)) + (0.25 * out) / shelf;
  const deep = (depth - shallows.depth) * smoothstep(out, shallows.falls, shelf);
  // Humps and hollows, more of them further down.
  const rough = (sin(x * 0.31 + 1.7 * sin(z * 0.17)) * cos(z * 0.27) + 0.45 * sin(x * 0.7 + z * 0.55)) * smoothstep(out, 4, 12);
  return near + deep + rough * 0.85;
}

/** Hollows the lakes out of the land and gives them banks. Leaves everything else exactly as it was. */
export function shapeLake(x: number, z: number, height: number): number {
  const at = lakeAt(x, z);
  if (!at) return height;
  const { lake, beyond, island } = at;
  const { level } = lake;
  if (beyond <= 0) return level - bedAt(lake, x, z, -beyond);
  // An island is low, however high the land was.
  const land = Math.max(island ? Math.min(height, level + 1.9) : height, level + config.rim);
  // High land takes longer to come down to the shore, so that it can always be walked.
  const bank = config.bank + config.fade * smoothstep(land - level, config.rim, 4);
  if (beyond < bank) return lerp(level + beyond * config.edge * (1 - beyond / bank / 2), land, smoothstep(beyond, 0, bank));
  return island ? land : lerp(land, height, smoothstep(beyond, bank, EDGE + 0.001));
}

/** Close enough to a lake that nothing else should be placed there. */
export const nearLake = (x: number, z: number, margin: number): boolean => lakeAt(x, z, margin) !== null;

/** Height of a lake over or beside a point of the ground, or a little below the ground when there is none. */
export function lakeLevel(x: number, z: number, ground: number): number {
  const at = lakeAt(x, z, config.bank * 0.95);
  // Never far below, or the jump would show as specks along the edges of triangles.
  return at ? at.lake.level : ground - 0.6;
}

/** Whether any of a lake's water may be in a rectangle. */
export function lakeIn(left: number, back: number, right: number, front: number): LakeData | null {
  return LAKES.find(({ x, z, radius }) => Math.hypot(x - clamp(x, left, right), z - clamp(z, back, front)) < radius * WANDER + 1) ?? null;
}

const lying = new Map<LakeData, Rock[]>();

/** Boulders in a lake, thickest along the drop from the shallows. Some stand out of the water. */
export function lakeRocks(lake: LakeData, random: () => number, groundHeight: (x: number, z: number) => number): readonly Rock[] {
  const known = lying.get(lake);
  if (known) return known;
  const { size: [small, large], from } = config.boulders;
  const rocks: Rock[] = [];
  for (let tries = 0; rocks.length < lake.boulders && tries < 2000; tries++) {
    const [angle, far] = [random() * Math.PI * 2, Math.sqrt(random()) * lake.radius * WANDER];
    const [x, z] = [lake.x + sin(angle) * far, lake.z + cos(angle) * far];
    const [big, a, b, c, turn, lean] = [random() ** 2.2, random(), random(), random(), random() * 7, random() * 0.6];
    const out = -beyondShore(lake, x, z, place).beyond;
    const wide = lerp(small, large, big);
    if (out < from + wide * 0.4 || random() < smoothstep(out, 6, 24) * 0.55) continue;
    if (rocks.some((rock) => Math.hypot(rock.x - x, rock.z - z) < (rock.size[0] + wide) * 0.62)) continue;
    const size: Rock['size'] = [wide * lerp(0.8, 1.15, a), wide * lerp(0.6, 1.1, b), wide * lerp(0.8, 1.15, c)];
    rocks.push({ x, y: groundHeight(x, z) + size[1] * 0.16, z, size, turn: [lean, turn, 0] });
  }
  lying.set(lake, rocks);
  return rocks;
}
