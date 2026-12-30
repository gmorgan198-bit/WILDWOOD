import {
  type BufferGeometry, BufferGeometry as Geometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, MathUtils, Mesh, MeshStandardMaterial, Object3D, type ShaderMaterial,
} from 'three';
import { type LakeData, lakeConfig as config, LAKES } from '../../data/lakes';
import { worldConfig } from '../../data/world';
import { drawnHeight } from '../../world/geometry';
import { lakeAt, lakeIn } from '../../world/lake';
import { groundHeight, type Rock, seededRandom } from '../../world/layout';
import type { Layer } from '../../world/stream';
import type { Wilds } from '../../world/wild';
import { wornRock } from '../forest/shapes';
import type { RiverSurface } from './riverSurface';
import { real, submerge, type WaterUniforms } from './submerged';

const { piece: PIECE, reach } = worldConfig;
const { lerp, smoothstep } = MathUtils;
/** Squares of the surface along a piece of the world. */
const CELLS = 64;
/** The surface carries on under the bank this far, so the bank always hides its edge. */
const OVERLAP = 0.9;

type PlantName = keyof typeof config.plants;
const PLANTS = Object.keys(config.plants) as PlantName[];

/** What one lake is drawn with. */
interface Look { surface: ShaderMaterial; stone: MeshStandardMaterial; plants: Record<PlantName, MeshStandardMaterial> }

/** The lakes: their surfaces, the boulders in them and what grows there, made square by square as the creature comes near. */
export class Lakes {
  readonly node = new Group();
  readonly layer: Layer = { reach: reach.land, urgent: 38, build: (ix, iz) => this.build(ix, iz) };
  private readonly looks = new Map<LakeData, Look>();
  private readonly rock = wornRock(7);
  private readonly shapes: Record<PlantName, BufferGeometry> = { reeds: reeds(), lilies: lilies(), weeds: weeds() };

  constructor(private readonly wilds: Wilds, private readonly shared: WaterUniforms, stone: MeshStandardMaterial, water: RiverSurface, teach: (material: MeshStandardMaterial) => void) {
    for (const lake of LAKES) {
      const level = { value: lake.level };
      // A copy, taught what the forest's own stone was taught, then about water.
      const own = stone.clone();
      own.onBeforeCompile = stone.onBeforeCompile;
      own.customProgramCacheKey = stone.customProgramCacheKey;
      submerge(own, shared, { level });
      const plant = (bend: number, roughness: number): MeshStandardMaterial => {
        const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness });
        teach(material);
        this.sway(material, bend);
        submerge(material, shared, { level });
        return material;
      };
      this.looks.set(lake, { surface: water.forLake(lake), stone: own, plants: { reeds: plant(0.05, 0.8), lilies: plant(0, 0.45), weeds: plant(0.3, 0.7) } });
    }
  }

  /** Bends with the water or the wind, more towards the top. */
  private sway(material: MeshStandardMaterial, most: number): void {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.uSway = this.shared.uTime;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSway;').replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float swayed = uSway * 0.8 + instanceMatrix[3].x * 0.5 + instanceMatrix[3].z * 0.37 - position.y * 1.8;
          transformed.xz += vec2(sin(swayed), cos(swayed * 0.77)) * position.y * position.y * ${real(most)};
        #endif`);
      // Lit from above on both sides.
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    material.customProgramCacheKey = () => `sway ${most} ${key}`;
  }

  private *build(ix: number, iz: number): Generator<void, () => void> {
    const [left, back] = [ix * PIECE, iz * PIECE];
    const lake = lakeIn(left, back, left + PIECE, back + PIECE);
    const look = lake && this.looks.get(lake);
    if (!lake || !look) return () => {};
    const made: (Mesh | InstancedMesh)[] = [];
    const surface = yield* this.surface(lake, left, back);
    if (surface) made.push(Object.assign(new Mesh(surface, look.surface), { renderOrder: 1 }));
    yield;
    const { sunken } = this.wilds.within(left, back, left + PIECE, back + PIECE);
    if (sunken.length) made.push(this.rocks(sunken, look.stone));
    for (const name of PLANTS) {
      const grown = yield* this.grow(name, lake, left, back, sunken, look.plants[name]);
      if (grown) made.push(grown);
      yield;
    }
    for (const mesh of made) {
      mesh.matrixAutoUpdate = false;
      this.node.add(mesh);
    }
    return () => {
      for (const mesh of made) {
        mesh.removeFromParent();
        if (mesh instanceof InstancedMesh) mesh.dispose();
        else mesh.geometry.dispose();
      }
    };
  }

  private *surface(lake: LakeData, left: number, back: number): Generator<void, BufferGeometry | null> {
    const cell = PIECE / CELLS;
    const row = CELLS + 1;
    const [position, depths, index]: [number[], number[], number[]] = [[], [], []];
    const known = new Map<number, number>();
    const point = (i: number, k: number): number => {
      const key = k * row + i;
      let found = known.get(key);
      if (found === undefined) {
        const [x, z] = [left + i * cell, back + k * cell];
        found = position.length / 3;
        position.push(x, lake.level, z);
        depths.push(lake.level - drawnHeight(x, z));
        known.set(key, found);
      }
      return found;
    };
    for (let k = 0; k < CELLS; k++) {
      if (k % 4 === 3) yield;
      for (let i = 0; i < CELLS; i++) {
        if (lakeAt(left + (i + 0.5) * cell, back + (k + 0.5) * cell, OVERLAP) === null) continue;
        const [a, b, c, d] = [point(i, k), point(i, k + 1), point(i + 1, k + 1), point(i + 1, k)];
        index.push(a, b, d, b, c, d);
      }
    }
    if (!index.length) return null;
    const count = depths.length;
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('depth', new Float32BufferAttribute(depths, 1));
    geometry.setAttribute('flow', new Float32BufferAttribute(new Float32Array(count * 2), 2));
    geometry.setAttribute('foam', new Float32BufferAttribute(new Float32Array(count), 1));
    geometry.setIndex(index);
    return geometry;
  }

  private rocks(rocks: readonly Rock[], stone: MeshStandardMaterial): InstancedMesh {
    const mesh = new InstancedMesh(this.rock, stone, rocks.length);
    const placer = new Object3D();
    rocks.forEach(({ x, y, z, turn, size }, i) => {
      placer.position.set(x, y, z);
      placer.rotation.set(...turn);
      placer.scale.set(...size);
      placer.updateMatrix();
      mesh.setMatrixAt(i, placer.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** In beds with open water between them, each kind at its own depths. */
  private *grow(name: PlantName, lake: LakeData, left: number, back: number, sunken: readonly Rock[], material: MeshStandardMaterial): Generator<void, InstancedMesh | null> {
    const { share, depth: [least, most], height: [low, tall] } = config.plants[name];
    const kind = PLANTS.indexOf(name);
    const random = seededRandom(Math.imul(left, 7331) ^ Math.imul(back, 1229) ^ (kind + 5));
    const placer = new Object3D();
    const tint = new Color();
    const found: { matrix: Object3D['matrix']; tint: Color }[] = [];
    for (let tries = 0; tries < share * PIECE * PIECE; tries++) {
      if (tries % 300 === 299) yield;
      const [x, z, luck, size, turn, shade] = [left + random() * PIECE, back + random() * PIECE, random(), random(), random() * 7, random()];
      const at = lakeAt(x, z, 1.2);
      if (!at) continue;
      const beds = Math.sin(x * 0.16 + kind * 2.1 + lake.seed) * Math.cos(z * 0.19 - kind * 1.3) + 0.35 * Math.sin(x * 0.53 + z * 0.41);
      if (luck > smoothstep(beds, -0.05, 0.55)) continue;
      const bed = groundHeight(x, z);
      const deep = lake.level - bed;
      if (deep < least || deep > most || sunken.some((rock) => Math.hypot(rock.x - x, rock.z - z) < rock.size[0] * 0.55)) continue;
      // Weed never quite reaches the top.
      const high = name === 'weeds' ? Math.min(lerp(low, tall, size), deep * 0.8) : lerp(low, tall, size);
      placer.position.set(x, name === 'lilies' ? lake.level + 0.012 + luck * 0.006 : drawnHeight(x, z) - 0.03, z);
      placer.rotation.set(0, turn, 0);
      placer.scale.set(name === 'lilies' ? high : lerp(0.8, 1.25, luck), high, name === 'lilies' ? high : lerp(0.8, 1.25, luck));
      placer.updateMatrix();
      found.push({ matrix: placer.matrix.clone(), tint: tint.setHSL(lerp(0.19, 0.27, shade), 0.12, lerp(0.7, 0.98, size)).clone() });
    }
    if (!found.length) return null;
    const mesh = new InstancedMesh(this.shapes[name], material, found.length);
    found.forEach((one, i) => {
      mesh.setMatrixAt(i, one.matrix);
      mesh.setColorAt(i, one.tint);
    });
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

/** Ribbons that taper to a point, one metre high, each leaning its own way. Facing up, so both sides are lit alike. */
function blades(count: number, wide: number, spread: number, lean: number, parts: number, low: Color, high: Color, seed: number, wave = 0): { position: number[]; colour: number[]; index: number[] } {
  const random = seededRandom(seed);
  const [position, colour, index]: [number[], number[], number[]] = [[], [], []];
  const tint = new Color();
  for (let n = 0; n < count; n++) {
    const [turn, out, tall, face] = [random() * 7, random() * spread, lerp(0.6, 1, random()), random() * 7];
    const [dx, dz, first] = [Math.sin(turn), Math.cos(turn), position.length / 3];
    for (let k = 0; k <= parts; k++) {
      const up = k / parts;
      const bent = out + lean * up * up;
      const half = wide * (1 - up ** 2.5) * 0.5 + 0.001;
      const twist = face + up * wave;
      const ruffle = wave * 0.03 * Math.sin(up * 11 + n);
      for (const side of [-1, 1]) {
        position.push(dx * bent + Math.cos(twist) * half * side + ruffle, up * tall, dz * bent + Math.sin(twist) * half * side);
        tint.lerpColors(low, high, up).toArray(colour, colour.length);
      }
      if (k < parts) index.push(first + k * 2, first + k * 2 + 1, first + k * 2 + 3, first + k * 2, first + k * 2 + 3, first + k * 2 + 2);
    }
  }
  return { position, colour, index };
}

function shape({ position, colour, index }: { position: number[]; colour: number[]; index: number[] }): BufferGeometry {
  const geometry = new Geometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colour, 3));
  geometry.setIndex(index);
  return geometry;
}

function reeds(): BufferGeometry {
  const made = blades(9, 0.026, 0.16, 0.16, 4, new Color(0.06, 0.07, 0.025), new Color(0.2, 0.22, 0.075), 31);
  // A brown head on a stalk in the middle.
  const brown = new Color(0.085, 0.045, 0.02);
  const stalk = new Color(0.13, 0.14, 0.05);
  const post = (from: number, to: number, r: number, tint: Color): void => {
    const first = made.position.length / 3;
    for (const y of [from, to]) for (let k = 0; k < 5; k++) {
      made.position.push(Math.sin(k * 1.2566) * r, y, Math.cos(k * 1.2566) * r);
      made.colour.push(tint.r, tint.g, tint.b);
    }
    for (let k = 0; k < 5; k++) made.index.push(first + k, first + ((k + 1) % 5), first + 5 + k, first + ((k + 1) % 5), first + 5 + ((k + 1) % 5), first + 5 + k);
  };
  post(0, 0.98, 0.004, stalk);
  post(0.8, 0.93, 0.014, brown);
  return shape(made);
}

/** A few round leaves lying on the water, each with its notch, and here and there a bud. */
function lilies(): BufferGeometry {
  const random = seededRandom(47);
  const [position, colour, index]: [number[], number[], number[]] = [[], [], []];
  const [middle, rim] = [new Color(0.075, 0.13, 0.035), new Color(0.12, 0.17, 0.045)];
  const round = 14;
  for (let n = 0; n < 5; n++) {
    const [turn, out, r, notch] = [n * 1.31 + random(), n === 0 ? 0 : lerp(0.24, 0.4, random()), lerp(0.09, 0.17, random()), random() * 7];
    const [cx, cz, first] = [Math.sin(turn) * out, Math.cos(turn) * out, position.length / 3];
    position.push(cx, 0, cz);
    middle.toArray(colour, colour.length);
    for (let k = 0; k <= round; k++) {
      const angle = notch + 0.2 + (k / round) * (Math.PI * 2 - 0.4);
      position.push(cx + Math.sin(angle) * r, 0.004, cz + Math.cos(angle) * r);
      rim.toArray(colour, colour.length);
      if (k < round) index.push(first, first + 1 + k, first + 2 + k);
    }
  }
  return shape({ position, colour, index });
}

const weeds = (): BufferGeometry => shape(blades(7, 0.075, 0.13, 0.1, 9, new Color(0.045, 0.06, 0.02), new Color(0.13, 0.19, 0.05), 53, 2.2));
