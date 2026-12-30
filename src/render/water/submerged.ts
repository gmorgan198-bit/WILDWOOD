import { type IUniform, type MeshStandardMaterial, type Texture } from 'three';
import { waterLook as look } from '../../data/water';
import type { DaylightUniforms } from '../daylight';

/** Values every water shader shares. Changing one here changes it everywhere. */
export interface WaterUniforms extends DaylightUniforms {
  [name: string]: IUniform;
  uWaterMap: { value: Texture };
  uTime: { value: number };
  /** 1 with the camera under water. */
  uCameraUnder: { value: number };
}

export const vec3 = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;
export const real = (n: number): string => n.toFixed(4);

const NO_WATER = -99;

export interface SubmergeOptions {
  /** Height of the water over this thing. Without it, the geometry gives a `level` for each point. */
  level?: { value: number };
  /** Stains the bank and lays a gravel bed. For the ground only. */
  bed?: boolean;
  /** Soaking for fur and skin: how wet, and up to what height of the resting body. */
  wet?: { amount: { value: number }; height: { value: number } };
}

/**
 * Teaches an ordinary material about water: anything below the surface loses its reds with
 * depth, fades into the colour of the water, and has light dancing on it. Doing this on the
 * things themselves, not the surface, means no second look at the scene is needed.
 */
export function submerge(material: MeshStandardMaterial, shared: WaterUniforms, options: SubmergeOptions = {}): void {
  const { level, bed, wet } = options;
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uWaterMap: shared.uWaterMap, uTime: shared.uTime, uCameraUnder: shared.uCameraUnder, uPale: shared.uPale });
    if (level) shader.uniforms.uLevel = level;
    if (wet) Object.assign(shader.uniforms, { uWet: wet.amount, uWetHeight: wet.height });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWaterAt;
        ${level ? '' : 'attribute float level; varying float vLevel;'}
        ${bed ? 'varying float vFlat;' : ''}
        ${wet ? 'varying float vRest;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 waterAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          waterAt = instanceMatrix * waterAt;
        #endif
        vWaterAt = (modelMatrix * waterAt).xyz;
        ${level ? '' : 'vLevel = level;'}
        ${bed ? 'vFlat = normal.y;' : ''}
        ${wet ? 'vRest = position.y;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWaterAt;
        uniform sampler2D uWaterMap;
        uniform float uTime, uCameraUnder;
        uniform vec3 uPale;
        ${level ? 'uniform float uLevel;' : 'varying float vLevel;'}
        ${bed ? 'varying float vFlat;' : ''}
        ${wet ? 'uniform float uWet, uWetHeight; varying float vRest;' : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float waterDeep = ${level ? 'uLevel' : 'vLevel'} - vWaterAt.y;
        ${bed ? `
        float shoreNoise = texture2D(uWaterMap, vWaterAt.xz * 0.31).b;
        float pebble = texture2D(uWaterMap, vWaterAt.xz * 0.93).b * 0.6 + shoreNoise * 0.4;
        float bedded = smoothstep(-0.16, 0.1, waterDeep + (shoreNoise - 0.5) * 0.14);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.098, 0.07) * (0.45 + pebble * 1.15), bedded);
        // Bare rock where it is too steep for soil.
        float strata = texture2D(uWaterMap, vec2(vWaterAt.z + vWaterAt.x, vWaterAt.y * 2.3) * 0.22).b;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.16) * (0.65 + strata * 0.5), smoothstep(0.78, 0.55, vFlat));
        float damp = smoothstep(-0.24, -0.03, waterDeep + (shoreNoise - 0.5) * 0.12);
        diffuseColor.rgb *= 1.0 - 0.42 * damp;
        // It shines where it is wet, but not under water.
        roughnessFactor = mix(roughnessFactor, mix(0.5, 1.0, smoothstep(0.04, 0.35, waterDeep)), damp);` : ''}
        ${wet ? `
        float soaked = uWet * (1.0 - smoothstep(uWetHeight - 0.03, uWetHeight + 0.03, vRest));
        diffuseColor.rgb *= 1.0 - ${real(look.wet.darken)} * soaked;
        roughnessFactor = mix(roughnessFactor, ${real(look.wet.roughness)}, soaked);` : ''}`)
      .replace('#include <opaque_fragment>', `
        if (waterDeep > 0.0) {
          vec2 lightAt = vWaterAt.xz / ${real(look.caustics.scale)} + vWaterAt.y * vec2(0.4, 0.25);
          float dance = min(texture2D(uWaterMap, lightAt + uTime * vec2(0.045, 0.03)).a,
            texture2D(uWaterMap, lightAt * 1.31 - uTime * vec2(0.035, 0.05)).a);
          float bright = smoothstep(0.0, 0.25, waterDeep) * (1.0 - smoothstep(0.8, ${real(look.caustics.deepest)}, waterDeep));
          outgoingLight += reflectedLight.directDiffuse * dance * bright * ${real(look.caustics.strength * 4)};
          vec3 toEye = normalize(cameraPosition - vWaterAt);
          // Light comes down, then back up to the eye if that is above the water.
          float lightLost = min(waterDeep, ${real(look.deep[0])}) + max(waterDeep - ${real(look.deep[0])}, 0.0) * ${real(look.deep[1])};
          float path = lightLost * (1.0 + (1.0 - uCameraUnder) / max(toEye.y, 0.3));
          outgoingLight *= exp(-${vec3(look.absorb)} * path);
          outgoingLight += diffuseColor.rgb * uPale * ${vec3(look.glow)} * uCameraUnder * smoothstep(1.5, 6.0, waterDeep);
          outgoingLight = mix(outgoingLight, ${vec3(look.scatter)} * uPale, (1.0 - exp(-${real(look.murk)} * path)) * (1.0 - uCameraUnder));
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `submerged ${Boolean(level)} ${Boolean(bed)} ${Boolean(wet)} ${key}`;
  material.needsUpdate = true;
}

export const dryLevel = NO_WATER;
