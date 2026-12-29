import { type BufferGeometry, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, MathUtils, MeshStandardMaterial, OneFactor, SkinnedMesh, Vector3, ZeroFactor } from 'three';
import { creatureLook } from '../../data/creatureLook';
import { cloud, CLOUD, fromHead, onHead, real } from './headSpace';

const { fur: config, eye, nose } = creatureLook;
const { smoothstep, lerp } = MathUtils;
const MOST_LAYERS = 64;

/**
 * Fur in layers: the skin drawn again and again, each time a little further out, showing only where a
 * hair reaches that far. One draw call. It follows the same bones as the skin and changes none of them.
 */
export class Coat {
  readonly mesh: SkinnedMesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly uniforms = { uLayers: { value: 1 }, uStir: { value: 0 }, uBreeze: { value: 0 }, uCloud: cloud };
  /** How rough the skin has to be at least. Under fur it must not shine through when wet. */
  private readonly dull = { value: 0 };
  private layers = 0;

  constructor(skin: SkinnedMesh) {
    const { geometry } = this;
    for (const [name, attribute] of Object.entries(skin.geometry.attributes)) geometry.setAttribute(name, attribute);
    const { long, lie } = comb(skin);
    geometry.setIndex(furred(skin.geometry.index as BufferAttribute, long));
    geometry.setAttribute('furLong', new BufferAttribute(long, 1));
    geometry.setAttribute('furLie', new BufferAttribute(lie, 3));
    geometry.setAttribute('furLayer', new InstancedBufferAttribute(Float32Array.from({ length: MOST_LAYERS }, (_, i) => i), 1));

    const under = skin.material as MeshStandardMaterial;
    under.onBeforeCompile = (shader) => {
      shader.uniforms.uDull = this.dull;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uDull;')
        .replace('#include <lights_physical_fragment>', 'roughnessFactor = max(roughnessFactor, uDull);\n#include <lights_physical_fragment>');
    };
    under.customProgramCacheKey = () => 'skin';
    const { map } = under;
    // Coverage softens the hairs. The picture's own alpha has to stay solid, or the page would show through.
    const material = new MeshStandardMaterial({
      map, roughness: 0.8, alphaToCoverage: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    });
    this.grow(material);
    this.mesh = new SkinnedMesh(geometry, material);
    this.mesh.name = 'Coat';
    this.mesh.bind(skin.skeleton, skin.bindMatrix);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // After everything solid, so that hidden hairs cost nothing.
    this.mesh.renderOrder = 1;
  }

  setLayers(layers: number): void {
    this.layers = Math.min(layers, MOST_LAYERS);
    this.mesh.visible = layers > 0;
    this.dull.value = layers > 0 ? 0.6 : 0;
  }

  update(distance: number, speed: number, seconds: number): void {
    const { fullWithin, fewest, stir } = config;
    const layers = Math.max(Math.round(this.layers * MathUtils.clamp(fullWithin / distance, fewest, 1)), 1);
    this.geometry.instanceCount = this.uniforms.uLayers.value = layers;
    const running = Math.min(speed / stir.fullSpeed, 1);
    this.uniforms.uStir.value = MathUtils.damp(this.uniforms.uStir.value, stir.still + stir.running * running, 5, seconds);
    this.uniforms.uBreeze.value = (this.uniforms.uBreeze.value + seconds * (1.6 + 7 * running)) % (Math.PI * 200);
  }

  private grow(material: MeshStandardMaterial): void {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */ `#include <common>
          attribute float furLong, furLayer;
          attribute vec3 furLie;
          uniform float uLayers, uStir, uBreeze, uWet, uWetHeight;
          varying vec3 vRoot, vLie;
          varying float vUp, vLong, vSoaked;`)
        .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          // The tips go first, so that they hide the layers under them.
          vUp = (uLayers - furLayer) / uLayers;
          vRoot = position;
          vLong = furLong;
          vSoaked = uWet * (1.0 - smoothstep(uWetHeight - 0.03, uWetHeight + 0.03, position.y));
          float stand = (0.62 - 0.22 * vUp) * mix(1.0, ${real(config.wet.height)}, vSoaked);
          float lean = (0.35 + 0.45 * vUp) * mix(1.0, ${real(config.wet.flat)}, vSoaked);
          vec3 stir = sin(uBreeze * vec3(1.0, 1.3, 0.8) + position.zxy * vec3(38.0, 31.0, 44.0)) * uStir * vUp * vUp * (1.0 - vSoaked);
          transformed += furLong * vUp * (normal * stand + furLie * lean + stir);
          vLie = furLie;`)
        .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
          vec3 combed = mat3(skinMatrix) * furLie;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vLie = normalMatrix * combed;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vRoot, vLie;
          varying float vUp, vLong, vSoaked;
          ${CLOUD}
          float chance(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
          /** One hair to each little cube: how high it stands here, and a shade of its own. */
          vec2 strand(vec3 p) {
            vec3 cube = floor(p);
            float own = chance(cube);
            vec3 off = fract(p) - 0.5 - (vec3(own, fract(own * 57.31), fract(own * 191.7)) - 0.5) * 0.45;
            return vec2((0.45 + 0.55 * fract(own * 23.7)) * (1.0 - dot(off, off) * 3.4), own);
          }`)
        .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
          const mat3 TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
          vec3 turned = TURN * vRoot;
          vec3 cubes = vRoot * ${real(config.hairs)};
          float across = length(fwidth(cubes));
          // Hairs too fine to see from here give way to tufts, and those to an even coat.
          float far = smoothstep(0.5, 1.4, across), farther = smoothstep(1.6, 4.0, across);
          vec2 hair = vec2(0.0), tuft = vec2(0.74, 0.5);
          if (far < 1.0) {
            vec2 one = strand(cubes), two = strand(turned * ${real(config.hairs)} + 17.0);
            hair = one.x > two.x ? one : two;
          }
          if (far > 0.0) {
            vec2 one = strand(vRoot * ${real(config.tufts)} + 5.0), two = strand(turned * ${real(config.tufts)} + 31.0);
            tuft = mix(one.x > two.x ? one : two, tuft, farther);
          }
          hair = mix(hair, tuft, far);
          float clump = cloudy(vRoot * 210.0) * 0.6 + cloudy(vRoot * 95.0) * 0.4;
          clump = mix(clump, smoothstep(0.35, 0.65, clump), vSoaked);
          float tall = hair.x * (0.62 + 0.62 * clump);
          float soft = max(fwidth(tall), 0.05) + farther * 0.2;
          diffuseColor.a = smoothstep(-soft, soft, tall - vUp * (0.45 + 0.55 * vUp));
          if (diffuseColor.a < 0.04) discard;
          // Fur blurs its own markings, so the dark ones are painted a little darker.
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb *= mix(1.0, mix(0.22, 1.08, smoothstep(0.02, 0.08, lum)), smoothstep(0.007, 0.009, vLong));
          // Dark at the roots, light at the tips.
          diffuseColor.rgb *= mix(1.0, mix(0.3, 1.2, smoothstep(0.0, 0.9, vUp)), smoothstep(0.001, 0.007, vLong));
          diffuseColor.rgb *= (0.74 + 0.52 * hair.y) * (0.78 + 0.44 * clump);`)
        // Wet hairs are glossy one by one, but never a smooth sheet like bare skin.
        .replace('#include <lights_physical_fragment>', `roughnessFactor = max(roughnessFactor, 0.5);
          #include <lights_physical_fragment>`)
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
          {
            // A soft band of light across the hairs, and tips that glow with the sun behind them.
            vec3 along = normalize(vLie + geometryNormal * 0.35);
            float turn = dot(along, normalize(directLight.direction + geometryViewDir));
            float band = pow(max(1.0 - turn * turn, 0.0), 42.0) * (0.05 + 0.03 * vSoaked) * vUp;
            float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.5) * pow(saturate(0.35 - 0.65 * dot(geometryViewDir, directLight.direction)), 2.0);
            reflectedLight.directSpecular += directLight.color * band * (0.4 + diffuseColor.rgb * 2.0);
            reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * rim * vUp * 0.5;
          }`);
    };
    material.customProgramCacheKey = () => 'coat';
  }
}

/** The triangles with fur to speak of. */
function furred(index: BufferAttribute, long: Float32Array): number[] {
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.some((at) => (long[at] as number) > config.bare)) kept.push(...corners);
  }
  return kept;
}

/** How long the fur is at each point of the skin, and which way it lies. */
function comb(skin: SkinnedMesh): { long: Float32Array; lie: Float32Array } {
  const { position, normal, skinIndex, skinWeight } = skin.geometry.attributes as BufferGeometry['attributes'] & Record<'position' | 'normal' | 'skinIndex' | 'skinWeight', BufferAttribute>;
  const bones = skin.skeleton.bones.map(({ name }) => ({ head: name === 'head', length: lengthOn(name), lie: lieOn(name) }));
  const [eyeL, eyeR, tip, brow] = [onHead(...eye.centre), onHead(-eye.centre[0], eye.centre[1], eye.centre[2]), onHead(...nose), onHead(0, 0.004, 0.075)];
  const { face, bib, shortest } = config;
  const [long, lie] = [new Float32Array(position.count), new Float32Array(position.count * 3)];
  const [p, n, way, away, local] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    away.copy(p).sub(brow).normalize();
    // Cheeks hang a little, which hides the edge of the jaw.
    away.y -= 0.45 * smoothstep(Math.abs(p.x), 0.02, 0.04);
    way.set(0, 0, 0);
    let length = 0, total = 0, head = 0;
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(i, k);
      const bone = bones[skinIndex.getComponent(i, k)];
      if (!bone || weight === 0) continue;
      length += bone.length * weight;
      total += weight;
      if (bone.head) head += weight;
      way.addScaledVector(bone.lie ?? away, weight);
    }
    length /= total;
    if (head > 0) {
      const { x, y, z } = fromHead(p, local);
      let here = lerp(face.muzzle, face.back, smoothstep(-z, -0.035, 0.03));
      here = Math.max(here, face.cheek * smoothstep(-z, -0.03, 0.012) * smoothstep(Math.abs(x), 0.022, 0.034) * (1 - smoothstep(y, 0.004, 0.018)));
      here = Math.max(here, face.jaw * smoothstep(-z, -0.05, 0) * smoothstep(-y, 0.024, 0.034));
      length = lerp(length, here, head);
    }
    // A bib down the front of the chest.
    const front = smoothstep(p.z, 0.09, 0.12) * (1 - smoothstep(p.z, 0.22, 0.25)) * smoothstep(p.y, 0.18, 0.205) * (1 - smoothstep(p.y, 0.28, 0.3));
    length = Math.max(length, bib * front * smoothstep(n.z, -0.2, 0.5));
    length *= smoothstep(Math.min(p.distanceTo(eyeL), p.distanceTo(eyeR)), 0.018, 0.031) * smoothstep(p.distanceTo(tip), 0.0085, 0.022);
    long[i] = Math.max(length, shortest);
    way.addScaledVector(n, -way.dot(n)).normalize().toArray(lie, i * 3);
  }
  return { long, lie };
}

function lengthOn(bone: string): number {
  const found = Object.entries(config.length).find(([name]) => bone.startsWith(name));
  if (!found) return config.shortest;
  return found[1] + (found[0] === 'tail' ? Number(bone.slice(4)) * config.tailGrowth : 0);
}

/** Along the body and down the limbs. Null on the head, where it lies away from the nose. */
function lieOn(bone: string): Vector3 | null {
  if (bone === 'head') return null;
  const way = /Arm|shin|thigh|hand|finger|foot|toes/.test(bone) ? new Vector3(0, -1, -0.35)
    : bone.startsWith('tail') ? new Vector3(0, 0.15, -1)
    : bone.startsWith('rudder') ? new Vector3(0, 0.62, -0.78)
    : bone.startsWith('ear') ? new Vector3(bone.endsWith('L') ? 0.5 : -0.5, 0.8, -0.1)
    : new Vector3(0, -0.4, -1);
  return way.normalize();
}
