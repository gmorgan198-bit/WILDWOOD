import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, Mesh, MeshStandardMaterial, type SkinnedMesh, Vector3 } from 'three';
import { creatureLook } from '../../data/creatureLook';
import { cloud, CLOUD, numbers, onHead, vec3 } from './headSpace';

const { eye, nose, whiskers } = creatureLook;

/** Eyes, nose and whiskers. Everything still moves with the bones it had before. */
export class Face {
  private readonly pupil = { value: eye.pupil.day as number };
  private readonly glint = { value: eye.glint.day as number };

  /** @param horn nose, claws, lids and the old whiskers, all in one. @param headAt where the head bone rests. */
  constructor(eyes: SkinnedMesh, horn: SkinnedMesh, headAt: Vector3, addToHead: (mesh: Mesh) => void) {
    this.paintEyes(eyes.material as MeshStandardMaterial);
    paintNose(horn.material as MeshStandardMaterial);
    shave(horn);
    addToHead(growWhiskers(headAt));
  }

  /** @param day 0 at night, 1 by day. Pupils open in the dark. */
  update(day: number): void {
    this.pupil.value = MathUtils.lerp(eye.pupil.night, eye.pupil.day, day);
    this.glint.value = MathUtils.lerp(eye.glint.night, eye.glint.day, day);
  }

  private paintEyes(material: MeshStandardMaterial): void {
    material.roughness = 0.07;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uPupil: this.pupil, uEyeGlint: this.glint, uCloud: cloud });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vEye; uniform float uPupil, uEyeGlint; ${CLOUD}`)
        .replace('#include <color_fragment>', /* glsl */ `
          {
            float side = sign(vEye.x);
            vec3 look = normalize(vEye - ${vec3(onHead(...eye.centre))} * vec3(side, 1.0, 1.0));
            // A little further forward than the ball itself, so both eyes meet what is ahead.
            vec3 ahead = normalize(vec3(side * 0.5, 0.045, 0.86));
            vec3 wide = normalize(cross(vec3(0.0, 1.0, 0.0), ahead)), high = cross(ahead, wide);
            vec2 at = dot(look, ahead) > 0.0 ? vec2(dot(look, wide), dot(look, high)) : vec2(9.0);
            float out_ = length(at);
            vec2 round_ = at / max(out_, 0.0001);
            // Fibres run from the pupil to the rim.
            float fibre = cloudy(vec3(round_ * 11.0, out_ * 5.0)) * 0.6 + cloudy(vec3(round_ * 30.0, out_ * 9.0)) * 0.4;
            vec3 iris = mix(vec3(0.62, 0.36, 0.06), vec3(0.42, 0.13, 0.02), smoothstep(0.45, 0.85, out_ + (fibre - 0.5) * 0.2));
            iris = mix(iris, vec3(0.42, 0.44, 0.12), 0.5 * (1.0 - smoothstep(uPupil + 0.03, uPupil + 0.2, out_ + (fibre - 0.5) * 0.16)));
            iris *= (0.4 + 1.2 * fibre) * (1.0 - 0.9 * smoothstep(0.68, 0.9, out_));
            // The lid shades the top, and light through the eye pools at the bottom.
            iris *= mix(1.0, 0.2, smoothstep(0.08, 0.6, at.y)) * (1.0 + 0.4 * smoothstep(0.0, 0.6, -at.y));
            float pupil = length(at * vec2(1.12, 0.95));
            diffuseColor.rgb = mix(vec3(0.004), iris * vec3(0.5, 0.42, 0.4), smoothstep(uPupil, uPupil + 0.035, pupil));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.016, 0.011), smoothstep(0.86, 0.93, out_));
          }`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          {
            // A window of sky in the wet of the eye.
            vec3 back = reflect(-normalize(vViewPosition), normal);
            outgoingLight += vec3(0.5, 0.62, 0.72) * smoothstep(0.25, 0.75, inverseTransformDirection(back, viewMatrix).y) * 0.04 * uEyeGlint;
            outgoingLight += vec3(1.0, 0.96, 0.88) * smoothstep(0.972, 0.985, dot(back, normalize(vec3(-0.38, 0.62, 0.68)))) * uEyeGlint;
          }
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'eye';
  }
}

function paintNose(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uCloud: cloud });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHorn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHorn = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHorn; ${CLOUD}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        {
          vec3 at = vHorn - ${vec3(onHead(...nose))};
          if (length(at) < 0.02) {
            float pebble = cloudy(vHorn * 1500.0), side = abs(at.x) - 0.0056;
            float nostril = 1.0 - smoothstep(0.6, 1.05, length(vec2(side, at.y + 0.0012 + 0.35 * side) / vec2(0.0034, 0.0021)));
            float groove = (1.0 - smoothstep(0.0002, 0.0009, abs(at.x))) * (1.0 - smoothstep(-0.003, 0.002, at.y));
            diffuseColor.rgb = mix(vec3(0.085, 0.04, 0.034), vec3(0.05, 0.022, 0.02), pebble) * (1.0 - 0.93 * nostril) * (1.0 - 0.6 * groove);
            roughnessFactor = mix(0.3, 0.55, pebble) + nostril * 0.4;
          }
        }`);
  };
  material.customProgramCacheKey = () => 'nose';
}

/** Takes the model's six straight whiskers away. They are the only pale things in that mesh. */
function shave({ geometry }: SkinnedMesh): void {
  const { index, attributes: { color } } = geometry;
  if (!index || !color) throw new Error('The nose and claws have no colours to tell the whiskers by');
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) if (color.getX(index.getX(i)) < 0.35) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  geometry.setIndex(kept);
}

/** Fine curved hairs in rows on the muzzle, and a few over each eye. One mesh, placed from the head bone. */
function growWhiskers(headAt: Vector3): Mesh {
  const STEPS = 9, SIDES = 4;
  const places: number[] = [], normals: number[] = [], shades: number[] = [], index: number[] = [];
  const next = numbers(3);
  const colour = new Color();
  const grow = (root: Vector3, way: Vector3, sag: Vector3, length: number, thickness: number): void => {
    const first = places.length / 3;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const middle = root.clone().addScaledVector(way, length * t).addScaledVector(sag, length * t * t).sub(headAt);
      const along = way.clone().addScaledVector(sag, 2 * t).normalize();
      const across = new Vector3(0, 1, 0).cross(along).normalize(), up = along.clone().cross(across);
      colour.set(whiskers.colour).multiplyScalar(MathUtils.lerp(0.55, 1, Math.min(t * 3, 1)));
      for (let k = 0; k < SIDES; k++) {
        const angle = (k / SIDES) * Math.PI * 2;
        const out = across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
        places.push(...middle.clone().addScaledVector(out, thickness * (1 - t * 0.88)).toArray());
        // Lit from all round, as so thin a hair is.
        normals.push(...out.multiplyScalar(0.4).add(up).normalize().toArray());
        shades.push(colour.r, colour.g, colour.b);
        const a = first + i * SIDES + k, b = first + i * SIDES + ((k + 1) % SIDES);
        if (i < STEPS) index.push(a, a + SIDES, b + SIDES, a, b + SIDES, b);
      }
    }
  };
  for (const side of [1, -1]) {
    for (let row = 0; row < whiskers.rows; row++) {
      const count = 3 + (row % 2);
      for (let k = 0; k < count; k++) {
        const t = k / 3;
        const root = onHead(side * (0.0165 + 0.0085 * t), -0.0115 - row * 0.0036, 0.0735 - 0.0125 * t);
        const way = new Vector3(side * (0.86 + 0.1 * t), 0.16 - row * 0.15 + (next() - 0.5) * 0.1, 0.36 - 0.6 * t).normalize();
        const [shortest, longest] = whiskers.length;
        grow(root, way, new Vector3(side * 0.02, -0.17 - 0.05 * next(), -0.38), MathUtils.lerp(shortest, longest, t) + 0.012 * next(), whiskers.thickness);
      }
    }
    for (let k = 0; k < whiskers.brows; k++) {
      const root = onHead(side * (0.02 + 0.006 * k), 0.0315, 0.045 - 0.004 * k);
      grow(root, new Vector3(side * (0.3 + 0.22 * k), 0.86, 0.25).normalize(), new Vector3(side * 0.1, -0.12, -0.42), whiskers.browLength + 0.006 * k, whiskers.browThickness);
    }
  }
  const geometry = new BufferGeometry().setIndex(index);
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(shades, 3));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  mesh.name = 'Whiskers';
  mesh.frustumCulled = false;
  return mesh;
}
