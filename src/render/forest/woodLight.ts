import {
  DataTexture, DoubleSide, type IUniform, LinearFilter, LinearMipmapLinearFilter, MathUtils, MeshDepthMaterial, type MeshStandardMaterial, RedFormat,
  RepeatWrapping, RGBAFormat, ShaderChunk, Texture, Vector3,
} from 'three';
import { forestConfig as config, SUN } from '../../data/forest';
import { undergrowth } from '../../world/forest';
import { giantRadius } from '../../world/giant';
import { GROUND_SIZE, type WorldLayout } from '../../world/layout';
import { SLIM } from '../../world/slim';

/** Values every woodland material shares. */
export interface WoodUniforms {
  [name: string]: IUniform;
  /** Height of the highest trunk between each place and the sun, over 40 m. */
  uShade: { value: Texture };
  /** Growth in red and shelter from the sky in green. */
  uFloor: { value: Texture };
  /** Repeating noise: soft, fibres, leaf gaps, fine. */
  uNoise: { value: Texture };
  uWind: { value: number };
  /** The creature, which plants lean away from. */
  uBody: { value: Vector3 };
  uEye: { value: Vector3 };
  /** How much stronger light in the air must be when it is added before the final grade. */
  uAdded: { value: number };
  /** How far off small plants are drawn. */
  uReach: { value: number };
}

export type Kind = 'plain' | 'creature' | 'bark' | 'stone' | 'ground' | 'leaf';
export interface WoodOptions {
  kind?: Kind;
  /** Plants that shrink away in the distance and lean from the creature. */
  small?: boolean;
  /** Too thick for light to come through, as moss is. */
  thick?: boolean;
  /** How much moss grows on it. */
  moss?: number;
}

const real = (n: number): string => n.toFixed(4);
const vec3 = (v: readonly number[]): string => `vec3(${v.map(real).join(', ')})`;
/** How far a shadow falls for each metre up. */
export const slant = `vec2(${real(SUN.x / SUN.y)}, ${real(SUN.z / SUN.y)})`;

/** Shader code for the sun at a place. More taps make softer edges. */
export const sunlight = (taps: number): string => /* glsl */ `
  uniform sampler2D uShade, uNoise, uFloor;
  uniform float uWind;
  vec3 woodAt;
  float mossy = 0.0;
  /** Share of the sun reaching a place through the trunks and the leaves overhead. */
  float woodSun(vec3 at) {
    vec2 foot = at.xz - ${slant} * at.y;
    // A few looks, pushed about a little, for soft and natural edges.
    vec2 rough = (texture2D(uNoise, foot * 0.8).ar - 0.5) * 0.3;
    float lit = 0.0;
    ${[[0, 0], [0.19, 0.12], [-0.15, 0.2]].slice(0, taps).map(([x, z]) => `lit += 1.0 - smoothstep(1.8, 3.6, texture2D(uShade, (foot + rough + vec2(${real(x as number)}, ${real(z as number)})) / ${real(GROUND_SIZE)} + 0.5).r * 40.0 - at.y);`).join('\n    ')}
    lit /= ${taps}.0;
    vec2 drift = vec2(sin(uWind * 0.31), cos(uWind * 0.23)) * 0.0035;
    float gaps = texture2D(uNoise, foot * 0.034 + drift).b * 0.65 + texture2D(uNoise, foot * 0.13 - drift * 2.6).b * 0.35;
    float through = mix(0.08, 1.0, smoothstep(0.41, 0.55, gaps));
    return lit * mix(through, 1.0, smoothstep(14.0, 28.0, at.y));
  }`;

/** Where wind, and the creature, bend a plant to. Written once, so its shadow bends with it. */
const bent = (small: boolean, eye: string): string => /* glsl */ `
        vec3 rootAt = instanceMatrix[3].xyz;
        ${small ? `transformed *= (1.0 - smoothstep(0.72, 1.0, distance(rootAt, ${eye}) / uReach)) * smoothstep(0.35, 1.1, distance(rootAt.xz, ${eye}.xz));` : ''}
        vec4 leafAt = instanceMatrix * vec4(transformed, 1.0);
        // Gusts cross the wood as slow waves. Small parts flutter within them.
        float gust = 0.55 + 0.45 * sin(uWind * 0.6 - dot(rootAt.xz, vec2(0.11, 0.08)));
        float beat = uWind * 1.7 + dot(rootAt.xz, vec2(1.3, 0.9));
        vec3 blown = vec3(sin(beat) + 0.5, 0.25 * sin(beat * 1.7), cos(beat * 0.83)) * gust;
        blown += 0.35 * sin(uWind * 5.3 + leafAt.xyz * 3.1) * gust;
        leafAt.xyz += blown * flex * ${real(config.wind.sway)};
        ${small ? `
        vec2 apart = leafAt.xz - uBody.xz;
        float near = 1.0 - smoothstep(0.1, 0.65, length(apart));
        near *= 1.0 - smoothstep(0.4, 1.0, abs(rootAt.y - uBody.y));
        float lift = max(leafAt.y - rootAt.y, 0.0);
        leafAt.xz += normalize(apart + 0.001) * near * lift * 0.75;
        leafAt.y -= near * lift * 0.6;` : ''}
        vec4 mvPosition = modelViewMatrix * leafAt;`;

/** Shadow of a plant, cast from its leaf shapes as they blow. */
export function plantShadow(material: MeshStandardMaterial, shared: WoodUniforms): MeshDepthMaterial {
  const shadow = new MeshDepthMaterial({ map: material.map, alphaTest: 0.5, side: DoubleSide });
  shadow.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float flex; uniform float uWind, uReach; uniform vec3 uBody, uEye;')
      .replace('#include <project_vertex>', `${bent(true, 'uEye')}
        gl_Position = projectionMatrix * mvPosition;`);
  };
  shadow.customProgramCacheKey = () => 'wood shadow';
  return shadow;
}

const COVER: Record<Kind, string> = {
  plain: '',
  creature: '',
  bark: /* glsl */ `
    vec3 woodUp = inverseTransformDirection(normal, viewMatrix);
    float soft = texture2D(uNoise, vec2(woodAt.x + woodAt.z, woodAt.y) * 0.23).r;
    float fine = texture2D(uNoise, vec2(woodAt.x - woodAt.z, woodAt.y * 0.8) * 1.9).a;
    float low = exp(-max(vRise, 0.0) / 2.2);
    // Thick on the tops of roots and branches, on the foot, and in tongues up one side.
    float side = dot(woodUp.xz, vec2(-0.55, 0.83)) * 0.5 + 0.5;
    mossy = smoothstep(0.62, 0.86, soft * 0.62 + low * 0.42 + max(woodUp.y, 0.0) * 0.75 + side * 0.24 + fine * 0.18 + uMoss - 0.5);`,
  stone: /* glsl */ `
    vec3 woodUp = inverseTransformDirection(normal, viewMatrix);
    vec3 faces = abs(woodUp); faces /= faces.x + faces.y + faces.z;
    vec4 grit = texture2D(uNoise, woodAt.zy * 0.7) * faces.x + texture2D(uNoise, woodAt.xz * 0.7) * faces.y + texture2D(uNoise, woodAt.xy * 0.7) * faces.z;
    float fine = grit.a;
    diffuseColor.rgb *= 0.35 + grit.r * 0.8 + grit.a * 0.35;
    mossy = smoothstep(0.5, 0.78, woodUp.y * 0.62 + grit.r * 0.5 + uMoss - 0.42);`,
  ground: '',
  leaf: '',
};

/**
 * Teaches an ordinary material about the wood: sun through gaps in the leaves, the long shadows of
 * the trunks, moss, light through leaves, and wind.
 */
export function woodland(material: MeshStandardMaterial, shared: WoodUniforms, { kind = 'plain', small = false, thick = false, moss = 0.5 }: WoodOptions = {}): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const mossAmount = { value: moss };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared, { uMoss: mossAmount });
    const covered = kind === 'bark' || kind === 'stone';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${covered ? 'varying float vRise;' : ''}
        ${kind === 'leaf' ? 'attribute float flex; uniform float uWind, uReach; uniform vec3 uBody;' : ''}`)
      .replace('#include <project_vertex>', kind !== 'leaf' ? `#include <project_vertex>
        ${covered ? 'vRise = transformed.y;' : ''}` : /* glsl */ `
${bent(small, 'cameraPosition')}
        gl_Position = projectionMatrix * mvPosition;`);
    if (kind === 'leaf') shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `
        #if defined(USE_SHADOWMAP) || defined(USE_TRANSMISSION)
          vec4 worldPosition = modelMatrix * leafAt;
        #endif`);

    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${sunlight(kind === 'leaf' ? 1 : 3)}
        ${kind === 'leaf' && !small ? 'uniform vec3 uBody;' : ''}
        ${covered ? 'varying float vRise; uniform float uMoss;' : ''}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        woodAt = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
        ${kind === 'leaf' && !small ? /* glsl */ `
        // Leaves between the eye and the creature thin out, so it can be followed through a crown.
        vec3 sight = uBody + vec3(0.0, 0.3, 0.0) - cameraPosition;
        float off = distance(woodAt, cameraPosition + sight * saturate(dot(woodAt - cameraPosition, sight) / dot(sight, sight)));
        if (smoothstep(0.25, 1.0, off) < fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))))) discard;` : ''}`)
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= woodSun(woodAt);'));
    if (covered) {
      fragment = fragment.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // In a sharp crease the bumps have no direction, and what is not a number would shine white.
        if (!(dot(normal, normal) > 0.5)) normal = nonPerturbedNormal;
        ${COVER[kind]}
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(${vec3(config.moss.dark)}, ${vec3(config.moss.bright)}, fine * fine * 1.3), mossy);
        roughnessFactor = mix(roughnessFactor, 1.0, mossy);
        normal = normalize(mix(normal, nonPerturbedNormal, mossy * 0.6) + (fine - 0.5) * mossy * 0.7 * vec3(1.0, -0.6, 0.0));`)
        // Moss is furry, so its edge lights up against the sun.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float edge = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
        float behind = pow(saturate(-dot(geometryViewDir, directLight.direction)), 2.0);
        reflectedLight.directDiffuse += directLight.color * mossy * edge * (0.03 + 0.36 * behind) * vec3(0.6, 0.56, 0.07) * (0.3 + fine);
        reflectedLight.indirectDiffuse *= mix(0.45, 1.0, smoothstep(-0.1, 1.2, vRise));`);
    }
    if (kind === 'ground') {
      fragment = fragment.replace('#include <map_fragment>', /* glsl */ `
        vec2 floorAt = woodAt.xz / ${real(GROUND_SIZE)} + 0.5;
        vec4 grown = texture2D(uFloor, floorAt);
        vec4 broad = texture2D(uNoise, woodAt.xz * 0.061);
        vec3 litter = mix(texture2D(map, woodAt.xz / 1.45).rgb, texture2D(map, woodAt.zx / 2.1 + 0.37).rgb, smoothstep(0.35, 0.65, broad.r));
        float fineMoss = texture2D(uNoise, woodAt.xz * 1.7).a;
        // Trodden earth on the trails, needles under the trees, moss where nobody walks.
        vec3 earth = vec3(0.086, 0.042, 0.022) * (0.55 + 0.9 * texture2D(uNoise, woodAt.xz * 0.9).a);
        float trodden = 1.0 - smoothstep(0.12, 0.4, grown.r + (fineMoss - 0.5) * 0.3);
        diffuseColor.rgb = mix(litter, mix(earth, litter, 0.72), trodden);
        float carpet = smoothstep(0.52, 0.72, broad.r * 0.6 + grown.r * 0.22 + fineMoss * 0.34);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(${vec3(config.moss.dark)}, ${vec3(config.moss.bright)}, fineMoss * fineMoss * 1.1), carpet * 0.88);
        diffuseColor.rgb *= 0.35 + 0.65 * grown.g;`)
        // Lumps of moss and litter catch the low sun.
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 lumps = vec2(texture2D(uNoise, woodAt.xz * 0.55).a - texture2D(uNoise, woodAt.xz * 0.55 + vec2(0.006, 0.0)).a, texture2D(uNoise, woodAt.xz * 0.55).a - texture2D(uNoise, woodAt.xz * 0.55 + vec2(0.0, 0.006)).a);
        normal = normalize(normal + (viewMatrix * vec4(lumps.x, 0.0, lumps.y, 0.0)).xyz * mix(2.0, 0.5, trodden) * smoothstep(0.6, 0.85, inverseTransformDirection(normal, viewMatrix).y));
        // Ledges and clefts where the ground is too steep to hold soil.
        float cliff = smoothstep(0.75, 0.55, inverseTransformDirection(nonPerturbedNormal, viewMatrix).y);
        vec2 face = vec2(woodAt.z + woodAt.x * 0.6, woodAt.y * 1.9) * 0.16;
        float ledge = texture2D(uNoise, face).r * 0.7 + texture2D(uNoise, face * 3.1).r * 0.3;
        vec2 cleft = ledge - vec2(texture2D(uNoise, face + vec2(0.012, 0.0)).r * 0.7 + texture2D(uNoise, face * 3.1 + vec2(0.037, 0.0)).r * 0.3, texture2D(uNoise, face + vec2(0.0, 0.012)).r * 0.7 + texture2D(uNoise, face * 3.1 + vec2(0.0, 0.037)).r * 0.3);
        normal = normalize(normal + (viewMatrix * vec4(0.0, cleft.y * 1.6, cleft.x, 0.0)).xyz * 3.2 * cliff);
        float clinging = cliff * smoothstep(0.5, 0.75, ledge + (texture2D(uNoise, face * 9.0).a - 0.5) * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.45 + ledge * 0.9, cliff), mix(${vec3(config.moss.dark)}, ${vec3(config.moss.bright)}, 0.35), clinging * 0.8);`);
    }
    // Always easy to see, even in deep shade.
    if (kind === 'creature') fragment = fragment.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= 1.55;`);
    if (kind === 'ground') fragment = fragment.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= grown.g;`);
    if (kind === 'leaf') {
      fragment = fragment
        // Pictures are drawn on nothing, so smaller copies of them darken unless this is undone.
        .replace('#include <map_fragment>', `
          vec4 leaf = texture2D(map, vMapUv);
          vec2 texels = fwidth(vMapUv) * 1024.0;
          leaf.rgb /= max(leaf.a, 0.08);
          leaf.a *= 1.0 + min(max(log2(max(texels.x, texels.y)), 0.0), 3.0) * 0.17;
          diffuseColor *= vec4(leaf.rgb, min(leaf.a, 1.0));`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Light comes through leaves, most of all when looking towards the sun.
        float facing = saturate(0.35 - 0.65 * dot(geometryNormal, directLight.direction));
        float behind = pow(saturate(-dot(geometryViewDir, directLight.direction)), 3.0);
        reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(0.86, 1.18, 0.26) * ${thick ? 'pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * behind * 0.5' : `(facing * 0.3 + behind * ${small ? '0.27' : '0.25'})`};`);
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `wood ${kind} ${small} ${thick} ${key}`;
  material.needsUpdate = true;
}

/** Whether a material, or the one it was copied from, has been taught already. */
export function isWoodland(material: MeshStandardMaterial): boolean {
  return material.customProgramCacheKey().includes('wood ');
}

/** Trunk shadows for the whole wood, worked out once: the sun does not move. */
export function createShadeMap({ giants, trees, limbs }: WorldLayout): DataTexture {
  const size = 1024;
  const data = new Uint8Array(size * size);
  const texel = GROUND_SIZE / size;
  const [sx, sz] = [SUN.x / SUN.y, SUN.z / SUN.y];
  const long = Math.hypot(sx, sz);
  /** A disc of trunk this high up, slid along the ground to where its shadow falls. */
  const stamp = (x: number, z: number, y: number, radius: number): void => {
    const [cx, cz] = [(x - sx * y + GROUND_SIZE / 2) / texel, (z - sz * y + GROUND_SIZE / 2) / texel];
    const r = Math.max(radius / texel, 0.75);
    const high = MathUtils.clamp((y / 40) * 255, 0, 255);
    for (let iz = Math.max(Math.ceil(cz - r), 0); iz <= Math.min(cz + r, size - 1); iz++) {
      const half = Math.sqrt(Math.max(r * r - (iz - cz) ** 2, 0));
      for (let ix = Math.max(Math.ceil(cx - half), 0); ix <= Math.min(cx + half, size - 1); ix++) {
        const i = iz * size + ix;
        if ((data[i] as number) < high) data[i] = high;
      }
    }
  };
  for (const { x, y, z, radius, tall } of giants) {
    for (let up = 0; up < 30; up += (radius * 0.4) / long) stamp(x, z, y + up * tall, giantRadius(0.6, up) * radius);
  }
  for (const { x, y, z, scale } of trees) {
    for (let up = 0; up < SLIM.height * scale; up += 0.12) stamp(x, z, y + up, SLIM.radius * scale * (1 - (0.8 * up) / (SLIM.height * scale)));
  }
  for (const { points } of limbs) {
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]] as [readonly number[], readonly number[]];
      for (let k = 0; k < 1; k += 0.05) {
        const [x, y, z, r] = [0, 1, 2, 3].map((n) => MathUtils.lerp(a[n] as number, b[n] as number, k)) as [number, number, number, number];
        stamp(x, z, y, r);
      }
    }
  }
  const map = new DataTexture(data, size, size, RedFormat);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createFloorMap({ giants, trees, rocks, logs, limbs }: WorldLayout): DataTexture {
  const size = 384;
  const data = new Uint8Array(size * size * 4);
  const shelter = new Float32Array(size * size).fill(1);
  const texel = GROUND_SIZE / size;
  const shade = (x: number, z: number, inner: number, outer: number, dark: number): void => {
    const [cx, cz, r] = [(x + GROUND_SIZE / 2) / texel - 0.5, (z + GROUND_SIZE / 2) / texel - 0.5, outer / texel];
    for (let iz = Math.max(Math.ceil(cz - r), 0); iz <= Math.min(cz + r, size - 1); iz++) {
      for (let ix = Math.max(Math.ceil(cx - r), 0); ix <= Math.min(cx + r, size - 1); ix++) {
        const far = Math.hypot(ix - cx, iz - cz) * texel;
        shelter[iz * size + ix] = (shelter[iz * size + ix] as number) * MathUtils.lerp(dark, 1, MathUtils.smoothstep(far, inner, outer));
      }
    }
  };
  for (const { x, z, radius } of giants) shade(x, z, radius * 1.3, radius * 1.3 + 2.2, 0.3);
  for (const { x, z, scale } of trees) shade(x, z, 0.2 * scale, 1.1 * scale, 0.5);
  for (const { kind, points: [foot] } of limbs) if (kind === 'trunk' && foot) shade(foot[0], foot[2], foot[3] * 0.75, foot[3] + 1.2, 0.4);
  for (const { x, z, size: [w, , d] } of rocks) shade(x, z, w * 0.3, (w + d) * 0.55, 0.45);
  for (const { position: [x, , z], length, radius, yaw } of logs) {
    for (let k = -0.5; k <= 0.5; k += 0.1) shade(x + Math.cos(yaw) * length * k, z - Math.sin(yaw) * length * k, radius * 0.6, radius * 2, 0.86);
  }
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const i = iz * size + ix;
      data[i * 4] = undergrowth((ix + 0.5) * texel - GROUND_SIZE / 2, (iz + 0.5) * texel - GROUND_SIZE / 2) * 255;
      data[i * 4 + 1] = (shelter[i] as number) * 255;
      data[i * 4 + 3] = 255;
    }
  }
  const map = new DataTexture(data, size, size, RGBAFormat);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Repeating noise in four grains, so shaders look it up instead of working it out. */
export function createNoise(): DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const lattice = Array.from({ length: 4096 }, (_, i) => MathUtils.seededRandom(i + 1));
  const at = (x: number, y: number, cells: number, salt: number): number => lattice[(((x % cells) + cells) % cells + (((y % cells) + cells) % cells) * 61 + salt * 977) & 4095] as number;
  const value = (u: number, v: number, cells: number, salt: number): number => {
    const [x, y] = [u * cells, v * cells];
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [MathUtils.smoothstep(x - ix, 0, 1), MathUtils.smoothstep(y - iy, 0, 1)];
    return MathUtils.lerp(MathUtils.lerp(at(ix, iy, cells, salt), at(ix + 1, iy, cells, salt), fx), MathUtils.lerp(at(ix, iy + 1, cells, salt), at(ix + 1, iy + 1, cells, salt), fx), fy);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v, i] = [x / size, y / size, (y * size + x) * 4];
      const soft = value(u, v, 4, 0) * 0.4 + value(u, v, 9, 1) * 0.3 + value(u, v, 19, 2) * 0.2 + value(u, v, 40, 3) * 0.1;
      const gaps = value(u, v, 7, 4) * 0.5 + value(u, v, 17, 5) * 0.35 + value(u, v, 37, 6) * 0.15;
      const fine = value(u, v, 31, 7) * 0.4 + value(u, v, 67, 8) * 0.35 + value(u, v, 127, 9) * 0.25;
      data[i] = MathUtils.clamp((soft - 0.5) * 1.9 + 0.5, 0, 1) * 255;
      data[i + 1] = value(u, v, 50, 10) * 255;
      data[i + 2] = MathUtils.clamp((gaps - 0.5) * 1.5 + 0.5, 0, 1) * 255;
      data[i + 3] = MathUtils.clamp((fine - 0.5) * 1.7 + 0.5, 0, 1) * 255;
    }
  }
  const map = new DataTexture(data, size, size, RGBAFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 4;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
