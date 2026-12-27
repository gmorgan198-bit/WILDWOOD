import { type BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector3 } from 'three';
import type { Animal } from '../../wildlife/animal';

/** How each kind of animal bends. Every one is given `p`, `n` and `pose`. See the kinds for what pose holds. */
const BENDS = {
  /** Pose: wing angle, folded, head pitch, legs tucked. */
  bird: /* glsl */ `
    if (part == 1) {
      float side = sign(p.x);
      p.x = side * mix(abs(p.x), 0.018 + (abs(p.x) - 0.018) * 0.74, pose.y);
      vec3 hinge = vec3(side * 0.018, joint.z, joint.w);
      p -= hinge;
      p.z *= 1.0 - 0.36 * pose.y;
      swing(p.xz, n.xz, -side * pose.y * 1.5);
      swing(p.xy, n.xy, side * (pose.x * (1.0 - pose.y) - pose.y * 1.2));
      p += hinge + vec3(side * 0.01, -0.017, 0.004) * pose.y;
    } else if (part == 3) pitch(p, n, joint.zw, pose.z * 0.7);
    else if (part == 4) { pitch(p, n, joint.zw, pose.w * 1.6); p.y += pose.w * 0.01; }`,
  /** Pose: gait, gallop, sitting up, tail curl. */
  squirrel: /* glsl */ `
    float reach = sin(pose.x) * pose.y;
    if (part == 5) pitch(p, n, joint.zw, -reach * 0.95 + pose.z * -0.75);
    else if (part == 6) pitch(p, n, joint.zw, reach * 0.85 + pose.z * 0.95);
    else if (part == 7) {
      // Bent evenly along its length, over the back when sitting.
      float along = joint.w - p.z;
      float curl = pose.w * 15.0 + 0.6 + reach * 2.5;
      float turn = along * curl;
      float lift = p.y - joint.z;
      p.y = joint.z + (1.0 - cos(turn)) / curl + lift * cos(turn);
      p.z = joint.w - sin(turn) / curl + lift * sin(turn);
      pitchNormal(n, -turn);
      pitch(p, n, joint.zw, pose.z * 1.15);
    } else if (part == 3) pitch(p, n, joint.zw, pose.z * 0.75);
    // The back arches and stretches in a gallop, and the whole animal rears up to sit.
    p.y += pose.y * (0.012 + 0.01 * cos(pose.x)) * (part > 4 && part < 7 ? 0.4 : 1.0);
    if (part != 6) pitch(p, n, vec2(0.03, -0.055), pose.y * cos(pose.x) * 0.16 - pose.z * 0.95);`,
  /** Pose: wing angle, and that of the hind pair. */
  insect: /* glsl */ `
    if (part == 1 || part == 2) {
      p.y -= joint.z;
      swing(p.xy, n.xy, sign(p.x) * (part == 1 ? pose.x : pose.y));
      p.y += joint.z;
    }`,
  soarer: /* glsl */ `
    if (part == 1) { float out1 = abs(p.x); p.y += out1 * pose.x * (0.7 + out1 * 0.6); }`,
} as const;

const BENDING = /* glsl */ `
  attribute vec4 joint, pose;
  void swing(inout vec2 p, inout vec2 n, float angle) {
    mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
    p = turn * p; n = turn * n;
  }
  void pitchNormal(inout vec3 n, float angle) { n.yz = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * n.yz; }
  // Nose down for a positive angle, about a height and a place along the body.
  void pitch(inout vec3 p, inout vec3 n, vec2 pivot, float angle) {
    p.yz -= pivot;
    p.yz = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * p.yz;
    p.yz += pivot;
    pitchNormal(n, angle);
  }`;

const bend = (kind: keyof typeof BENDS): string => `${BENDING}
  void bend(inout vec3 p, inout vec3 n) { int part = int(joint.x + 0.5); ${BENDS[kind]} }`;

/** All the animals of one kind, in one draw call. Only those that are awake are sent to be drawn. */
export class Herd {
  readonly mesh: InstancedMesh;
  private readonly poses: InstancedBufferAttribute;
  private readonly coats: readonly InstancedBufferAttribute[];
  private readonly colours: readonly (readonly Color[])[];
  private readonly matrix = new Matrix4();
  private readonly scale = new Vector3();

  constructor(shape: BufferGeometry, private readonly animals: readonly Animal[], kind: keyof typeof BENDS, shadow = false) {
    const count = Math.max(animals.length, 1);
    this.poses = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.coats = ['coatBack', 'coatUnder', 'coatHead'].map((name) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      shape.setAttribute(name, attribute);
      return attribute;
    });
    shape.setAttribute('pose', this.poses);
    this.colours = animals.map(({ coat }) => coat.map((hex) => new Color(hex)));
    const material = new MeshStandardMaterial({ roughness: 0.85, side: DoubleSide, envMapIntensity: 0.6 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 coatBack, coatUnder, coatHead;
          varying vec4 vCoat;
          varying vec3 vRaw;
          ${bend(kind)}`)
        .replace('#include <beginnormal_vertex>', `vec3 bent = position;
          vec3 objectNormal = normal;
          bend(bent, objectNormal);
          vRaw = position;
          int coat = int(joint.y + 0.5);
          vCoat = vec4(coat == 0 ? coatBack : coat == 1 ? coatUnder : coat == 2 ? coatHead : coat == 3 ? vec3(0.008) : coat == 5 ? coatBack * 0.55 : vec3(0.5, 0.55, 0.55), coat == 4 ? 0.0 : 1.0);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec4 vCoat;
          varying vec3 vRaw;
          float grain(vec3 p) {
            vec3 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec4 a = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
            vec4 low = fract(sin(a) * 4375.5), high = fract(sin(a + 113.0) * 4375.5);
            vec4 m = mix(low, high, f.z);
            vec2 s = mix(m.xz, m.yw, f.x);
            return mix(s.x, s.y, f.y);
          }`)
        // Clear wings let most of what is behind them through.
        .replace('#include <color_fragment>', `diffuseColor.rgb *= vCoat.rgb;
          ${kind === 'bird' || kind === 'squirrel' ? `
          // Hair and feathers lie along the body. Too fine to see from far off, where it would only sparkle.
          vec3 lie = vRaw * vec3(620.0, 620.0, 170.0);
          float seen = 1.0 - smoothstep(0.4, 1.3, max(fwidth(lie.x), max(fwidth(lie.y), fwidth(lie.z))));
          diffuseColor.rgb *= 1.0 + seen * (grain(lie) * 0.95 - 0.47) + (grain(vRaw * 95.0) - 0.5) * 0.45;` : ''}
          if (vCoat.a < 0.5 && fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) > 0.42) discard;`);
    };
    material.customProgramCacheKey = () => `herd ${kind}`;
    this.mesh = new InstancedMesh(shape, material, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    if (shadow) {
      this.mesh.castShadow = true;
      const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
      depth.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${bend(kind)}`)
          .replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 unused = vec3(0.0, 1.0, 0.0); bend(transformed, unused);');
      };
      depth.customProgramCacheKey = () => `herd depth ${kind}`;
      this.mesh.customDepthMaterial = depth;
    }
  }

  update(): void {
    let count = 0;
    this.animals.forEach(({ awake, at, turn, size, grown, pose }, i) => {
      if (!awake) return;
      this.mesh.setMatrixAt(count, this.matrix.compose(at, turn, this.scale.setScalar(size * grown)));
      this.poses.setXYZW(count, ...pose);
      this.coats.forEach((attribute, k) => (this.colours[i]?.[k] as Color).toArray(attribute.array, count * 3));
      count++;
    });
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    for (const attribute of [this.mesh.instanceMatrix, this.poses, ...this.coats]) attribute.needsUpdate = true;
  }
}
