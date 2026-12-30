import { AdditiveBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { waterLook } from '../../data/water';
import { real, type WaterUniforms } from './submerged';

const { beams: look } = waterLook;

/** Sunlight coming down through the ripples, seen from under water. The same few beams are always round the eye, each at home in its own place. */
export class Beams {
  readonly mesh: Mesh;
  private readonly top = { value: 0 };
  private readonly strength = { value: 0 };
  private readonly eye = { value: new Vector3() };

  constructor(shared: WaterUniforms) {
    const geometry = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1, 1, 6);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    const own = new Float32Array(look.count * 4).map(() => Math.random());
    geometry.setAttribute('own', new InstancedBufferAttribute(own, 4));
    geometry.instanceCount = look.count;
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { uTime: shared.uTime, uSun: shared.uSun, uGlint: shared.uGlint, uTop: this.top, uStrength: this.strength, uEyeAt: this.eye },
      vertexShader: /* glsl */ `
        attribute vec4 own;
        uniform float uTime, uTop;
        uniform vec3 uSun, uEyeAt;
        varying float vAcross, vDown, vShown;
        void main() {
          const float wide = ${real(look.spread)};
          vec2 home = own.xy * wide * 2.0 + uTime * vec2(0.05, 0.03);
          vec2 near = mod(home - uEyeAt.xz + wide, wide * 2.0) - wide;
          // Water bends the light towards straight down.
          vec3 ray = normalize(vec3(uSun.x * 0.75, sqrt(max(1.0 - 0.5625 * (1.0 - uSun.y * uSun.y), 0.0)), uSun.z * 0.75));
          float down = 0.5 - position.y;
          vec3 at = vec3(uEyeAt.x + near.x, uTop, uEyeAt.z + near.y) - ray * down * ${real(look.length)};
          vec3 side = normalize(cross(ray, at - cameraPosition + vec3(0.001)));
          at += side * position.x * mix(0.25, 1.0, own.z) * ${real(look.width)} * (1.0 + down * 0.8);
          vAcross = position.x * 2.0;
          vDown = down;
          float beat = 0.5 + 0.5 * sin(uTime * (0.35 + own.w * 0.5) + own.w * 40.0);
          vShown = beat * beat * smoothstep(wide, wide * 0.55, length(near)) * smoothstep(0.8, 2.5, length(at - cameraPosition));
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlint;
        uniform float uStrength;
        varying float vAcross, vDown, vShown;
        void main() {
          float soft = (1.0 - vAcross * vAcross) * (1.0 - vDown) * (1.0 - vDown) * smoothstep(0.0, 0.05, vDown);
          vec3 light = min(uGlint, vec3(1.0)) * vec3(0.45, 0.95, 0.8);
          gl_FragColor = vec4(light * soft * soft * vShown * uStrength, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = Object.assign(new Mesh(geometry, material), { frustumCulled: false, renderOrder: 3, visible: false });
  }

  /** @param surface height of the water overhead, or null out of it. */
  update(eye: Vector3, surface: number | null): void {
    this.mesh.visible = surface !== null;
    if (surface === null) return;
    this.top.value = surface;
    this.eye.value.copy(eye);
    this.strength.value = look.strength * Math.exp(-(surface - eye.y) * look.fade);
  }
}
