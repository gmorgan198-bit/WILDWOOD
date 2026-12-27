import {
  AdditiveBlending, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, DataUtils, DoubleSide, Group, HalfFloatType,
  InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, MathUtils, Mesh, Points, RedFormat, ShaderMaterial,
  UniformsLib, UniformsUtils,
} from 'three';
import { driftConfig as config } from '../../data/drift';
import { forestConfig, SUN } from '../../data/forest';
import { LOWER } from '../../data/river';
import { GROUND_SIZE, groundHeight, seededRandom } from '../../world/layout';
import { nearRiver } from '../../world/river';
import { sunlight, type WoodUniforms } from './woodLight';

const { lerp } = MathUtils;
const real = (n: number): string => n.toFixed(5);
const vec3 = (v: readonly number[]): string => `vec3(${v.map(real).join(', ')})`;
const sunward = vec3(SUN.clone().normalize().toArray());

/** Height of the ground, or of the water over it, for things to land on. */
function createHeights(): DataTexture {
  const size = 256;
  const data = new Uint16Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const [x, z] = [((i + 0.5) / size - 0.5) * GROUND_SIZE, ((j + 0.5) / size - 0.5) * GROUND_SIZE];
      const ground = groundHeight(x, z);
      data[j * size + i] = DataUtils.toHalfFloat(nearRiver(x, z, 0) ? Math.max(ground, LOWER) : ground);
    }
  }
  const texture = new DataTexture(data, size, size, RedFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

const PLACE = /* glsl */ `
  uniform sampler2D uHeights;
  float landAt(vec2 at) { return texture2D(uHeights, at / ${real(GROUND_SIZE)} + 0.5).r; }
  /** The same square of air always surrounds the eye: what leaves by one side comes in by the other. */
  vec2 around(vec2 at, float side) { return cameraPosition.xz + mod(at - cameraPosition.xz + side * 0.5, side) - side * 0.5; }
  /** Nothing is seen to come or go at the sides. */
  float within(vec2 at, float side) {
    vec2 off = abs(at - cameraPosition.xz) / (side * 0.5);
    return 1.0 - smoothstep(0.8, 1.0, max(off.x, off.y));
  }
  vec4 chance(float n) { return fract(sin(n * vec4(12.9898, 78.233, 37.719, 93.989)) * 4375.8545); }`;

/**
 * Falling leaves, pollen, dust and fireflies. Each one's place follows from the time alone, worked
 * out as it is drawn, so they cost two draws and nothing else.
 */
export class Drift {
  readonly node = new Group();
  private readonly leaves: Mesh<InstancedBufferGeometry>;
  private readonly motes: Points;
  /** Pixels in half the height of the picture. */
  private readonly half = { value: 400 };

  constructor(wood: WoodUniforms) {
    const heights = { value: createHeights() };
    const random = seededRandom(63);
    this.leaves = new Mesh(leafGeometry(random), leafMaterial({ ...wood, uHeights: heights }));
    this.motes = new Points(moteGeometry(random), moteMaterial({ ...wood, uHeights: heights, uHalf: this.half }));
    this.motes.renderOrder = 3;
    for (const thing of [this.leaves, this.motes]) thing.frustumCulled = false;
    this.node.add(this.leaves, this.motes);
  }

  /** @param share of them all to draw, 0 to 1. */
  setShare(share: number): void {
    this.leaves.geometry.instanceCount = Math.round(config.leaves.count * share);
    this.motes.geometry.setDrawRange(0, Math.round(this.motes.geometry.getAttribute('position').count * share));
  }

  /** @param height of the picture in pixels. */
  resize(height: number): void {
    this.half.value = height / 2;
  }
}

function leafGeometry(random: () => number): InstancedBufferGeometry {
  // A blade folded a little along its middle and curled at the ends.
  const outline = [[-0.5, 0.012], [-0.28, 0.17], [0, 0.23], [0.27, 0.14], [0.5, 0]] as const;
  const points = outline.flatMap(([x, w]) => [x, 0.35 * x * x, -w, x, 0.35 * x * x - w * 0.3, 0, x, 0.35 * x * x, w]);
  const index = outline.slice(1).flatMap((_, i) => {
    const a = i * 3;
    return [a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4];
  });
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const { count, from, fall, size, colours } = config.leaves;
  const [seed, tint] = [new Float32Array(count * 4), new Float32Array(count * 3)];
  for (let i = 0; i < count; i++) {
    seed.set([random() * 100, lerp(...from, random()), lerp(...fall, random()), lerp(...size, random())], i * 4);
    const colour = colours[Math.floor(random() * colours.length)] as readonly number[];
    const light = lerp(0.75, 1.25, random());
    tint.set(colour.map((part) => part * light), i * 3);
  }
  geometry.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
  geometry.setAttribute('tint', new InstancedBufferAttribute(tint, 3));
  geometry.instanceCount = count;
  return geometry;
}

function leafMaterial(shared: WoodUniforms): ShaderMaterial {
  const { around, lie } = config.leaves;
  const { sun, sky, earth } = { sun: [1, 0.76, 0.44], sky: [0.5, 0.61, 0.56], earth: [0.09, 0.09, 0.028] };
  const { strength, fill } = forestConfig.light;
  return new ShaderMaterial({
    side: DoubleSide, fog: true,
    uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), ...shared },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute vec4 seed;
      attribute vec3 tint;
      uniform vec3 uBody;
      varying vec3 vColor, vNormalAt;
      varying float vSun;
      ${sunlight(1)}
      ${PLACE}
      mat3 turnY(float a) { float s = sin(a), c = cos(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
      mat3 tip(float a) { float s = sin(a), c = cos(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
      void main() {
        float falling = seed.y / seed.z;
        float whole = falling + ${real(lie)};
        float clock = uWind + seed.x * whole;
        float t = mod(clock, whole);
        // A new place and a new way of falling every time.
        vec4 luck = chance(seed.x + floor(clock / whole) * 0.37);
        float up = max(seed.y - t * seed.z, 0.0);
        float loose = smoothstep(0.0, 0.8, up);
        // Swings from side to side like a pendulum, tipping as it goes, and turns slowly.
        float beat = t * (1.7 + luck.z * 1.3) + luck.w * 6.28;
        float swing = 0.22 + 0.3 * luck.w;
        float yaw = luck.z * 6.28 + min(t, falling) * (luck.x - 0.5) * 1.8;
        vec2 side = vec2(sin(yaw), cos(yaw));
        vec2 at = luck.xy * ${real(around)} + vec2(0.34, 0.12) * min(t, falling) + side * sin(beat) * swing * loose;
        at = around(at, ${real(around)});
        // Moves out of the creature's way.
        vec2 apart = at - uBody.xz;
        float land = landAt(at);
        float near = (1.0 - smoothstep(0.12, 0.6, length(apart))) * (1.0 - smoothstep(0.3, 0.9, abs(land + up - uBody.y)));
        at += normalize(apart + 0.001) * near * 0.3;
        vec3 middle = vec3(at.x, land + up + 0.025 + abs(cos(beat)) * swing * 0.35 * loose, at.y);
        float size = seed.w * smoothstep(0.0, 1.2, t) * (1.0 - smoothstep(whole - 1.5, whole, t))
          * within(at, ${real(around)}) * smoothstep(0.35, 0.9, distance(middle, cameraPosition));
        mat3 turn = turnY(yaw) * tip(-cos(beat) * 0.85 * loose + (luck.y - 0.5) * 0.3);
        vec3 place = middle + turn * position * size;
        vNormalAt = turn * normal;
        vColor = tint;
        vSun = woodSun(middle);
        vec4 mvPosition = viewMatrix * vec4(place, 1.0);
        gl_Position = size > 0.001 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vColor, vNormalAt;
      varying float vSun;
      void main() {
        vec3 up = normalize(vNormalAt) * (gl_FrontFacing ? 1.0 : -1.0);
        float facing = dot(up, ${sunward});
        // Lit from the front, or glowing with the sun behind it.
        float sun = max(facing, 0.0) + max(-facing, 0.0) * 0.55;
        vec3 light = ${vec3(sun)} * sun * vSun * ${real(strength / Math.PI)}
          + mix(${vec3(earth)}, ${vec3(sky)}, up.y * 0.5 + 0.5) * ${real(fill / Math.PI)};
        gl_FragColor = vec4(vColor * light, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** One cloud of points of three kinds, mixed so that any share of it has some of each. */
function moteGeometry(random: () => number): BufferGeometry {
  const kinds = [config.dust, config.pollen, config.fireflies];
  const all = kinds.flatMap(({ count, around, size }, kind) => Array.from({ length: count }, () => ({
    order: random(), at: [random() * around[0], random() * around[1], random() * around[0]],
    seed: [random() * 100, lerp(size[0], size[1], random() ** 2), kind],
  }))).sort((a, b) => a.order - b.order);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(all.flatMap(({ at }) => at)), 3));
  geometry.setAttribute('seed', new BufferAttribute(new Float32Array(all.flatMap(({ seed }) => seed)), 3));
  return geometry;
}

function moteMaterial(shared: WoodUniforms): ShaderMaterial {
  const { dust, pollen, fireflies } = config;
  const each = (of: (kind: { readonly around: readonly number[]; readonly colour: readonly number[]; readonly strength: number }) => string): string => `kind < 0.5 ? ${of(dust)} : kind < 1.5 ? ${of(pollen)} : ${of(fireflies)}`;
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uHalf, uAdded;
      varying vec3 vGlow;
      varying float vCore;
      ${sunlight(1)}
      ${PLACE}
      void main() {
        float kind = seed.z, t = uWind, own = seed.x;
        vec2 space = ${each(({ around }) => `vec2(${around.map(real).join(', ')})`)};
        vec3 at = position;
        float shine;
        if (kind < 1.5) {
          // Carried by slow air that curls, a little differently at every height.
          at += vec3(0.1, -0.025, 0.05) * t * (0.6 + fract(own) * 0.8);
          at += vec3(sin(t * 0.31 + own + at.y), 0.6 * sin(t * 0.23 + own * 2.0), cos(t * 0.27 + own * 1.7 + at.y)) * 0.35;
          at += vec3(sin(t * 1.3 + own * 3.0), sin(t * 1.1 + own * 5.0), cos(t * 1.5 + own)) * 0.03;
          at.xz = around(at.xz, space.x);
          at.y = cameraPosition.y + mod(at.y - cameraPosition.y + space.y * 0.5, space.y) - space.y * 0.5;
        } else {
          // Wanders low over the plants.
          at.xz += vec2(sin(t * 0.37 + own) + 0.5 * sin(t * 0.9 + own * 3.0), cos(t * 0.33 + own * 1.7) + 0.5 * cos(t * 0.8 + own * 2.0)) * 0.7;
          at.xz = around(at.xz, space.x);
          at.y += landAt(at.xz) + 0.3 + 0.2 * sin(t * 0.7 + own * 2.0);
        }
        vec3 off = at - cameraPosition;
        float far = length(off);
        float lit = woodSun(at);
        if (kind < 1.5) {
          // Brightest looking towards the sun, and nothing at all in the shade.
          float toward = max(dot(off / far, ${sunward}), 0.0);
          shine = lit * (0.3 + 1.7 * pow(toward, 3.0)) * (0.8 + 0.2 * sin(t * 2.0 + own * 9.0));
          shine *= 1.0 - smoothstep(0.75, 1.0, abs(off.y) / (space.y * 0.5));
        } else {
          // Lights up slowly, holds, and goes dark for a while.
          float beat = fract(t * 0.16 + fract(own * 7.3));
          shine = smoothstep(0.0, 0.1, beat) * (1.0 - smoothstep(0.22, 0.45, beat)) * (1.0 - smoothstep(0.05, 0.4, lit));
        }
        shine *= within(at.xz, space.x) * smoothstep(0.3, 1.0, far);
        float pixels = seed.y * 2.0 * projectionMatrix[1][1] * uHalf / far;
        // Smaller than a dot is drawn as a fainter dot, so nothing flickers.
        float least = 1.6;
        shine *= min(1.0, pixels * pixels / (least * least));
        vGlow = (${each(({ colour, strength }) => `${vec3(colour)} * ${real(strength)}`)}) * shine * uAdded;
        vCore = step(1.5, kind);
        gl_PointSize = clamp(pixels, least, 48.0);
        gl_Position = shine > 0.004 ? projectionMatrix * viewMatrix * vec4(at, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vGlow;
      varying float vCore;
      void main() {
        vec2 at = gl_PointCoord * 2.0 - 1.0;
        float soft = max(1.0 - dot(at, at), 0.0);
        // A firefly is a small bright point in a faint halo.
        float shape = mix(soft, soft * soft * soft * 0.35 + smoothstep(0.86, 0.97, soft), vCore);
        gl_FragColor = vec4(vGlow * shape, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
