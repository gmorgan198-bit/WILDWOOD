import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, type IUniform, MathUtils, Points, ShaderMaterial, UniformsLib, UniformsUtils, type Vector3,
} from 'three';
import { waterLook } from '../../data/water';

export type ParticleKind = 'drop' | 'bubble' | 'mist' | 'silt';

const COUNT = waterLook.particles;
/** Weight, slowing, growth a second, and opacity. */
const KINDS = {
  drop: { fall: 9.81, slow: 0.4, grow: 0, alpha: 0.75, look: 0 },
  bubble: { fall: -3.2, slow: 5.5, grow: 0.15, alpha: 0.6, look: 1 },
  mist: { fall: -0.02, slow: 1.3, grow: 0.55, alpha: 0.1, look: 2 },
  silt: { fall: 0.03, slow: 2.2, grow: 0.5, alpha: 0.22, look: 3 },
} as const;

/** Every drop, bubble, puff of mist and swirl of silt, in one pool and one draw. The oldest makes way. */
export class Particles {
  readonly points: Points;
  private readonly position = new Float32Array(COUNT * 3);
  /** Size in metres, opacity, and which look it has. */
  private readonly look = new Float32Array(COUNT * 3);
  private readonly velocity = new Float32Array(COUNT * 3);
  private readonly age = new Float32Array(COUNT).fill(9);
  private readonly life = new Float32Array(COUNT).fill(1);
  private readonly size = new Float32Array(COUNT);
  private readonly kind: ParticleKind[] = Array.from({ length: COUNT }, () => 'drop');
  private next = 0;
  private readonly attributes: BufferAttribute[];
  private readonly scale = { value: 500 };

  /** @param pale how light spray is at this time of day. */
  constructor(pale: IUniform) {
    const geometry = new BufferGeometry();
    this.attributes = [new BufferAttribute(this.position, 3), new BufferAttribute(this.look, 3)];
    for (const attribute of this.attributes) attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.attributes[0] as BufferAttribute);
    geometry.setAttribute('look', this.attributes[1] as BufferAttribute);
    this.points = new Points(geometry, new ShaderMaterial({
      uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), uScale: this.scale, uPale: pale },
      transparent: true, depthWrite: false, fog: true,
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        attribute vec3 look;
        uniform float uScale;
        varying float vAlpha, vKind;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float away = max(-mvPosition.z, 0.01);
          vKind = look.z;
          // Fades before it would fill the screen.
          vAlpha = look.y * smoothstep(0.15, look.z > 1.5 ? 2.2 : 0.4, away);
          gl_PointSize = vAlpha > 0.0 ? clamp(look.x * uScale / away, 1.0, 320.0) : 0.0;
          gl_Position = vAlpha > 0.0 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uPale;
        varying float vAlpha, vKind;
        void main() {
          vec2 at = gl_PointCoord * 2.0 - 1.0;
          float far = dot(at, at);
          if (far > 1.0) discard;
          float alpha = vAlpha;
          vec3 color = vec3(0.62, 0.66, 0.64);
          if (vKind < 0.5) alpha *= 1.0 - far * far;
          else if (vKind < 1.5) {
            // A bright rim, and a spot of sky.
            float spot = smoothstep(0.12, 0.0, dot(at - vec2(-0.3, -0.35), at - vec2(-0.3, -0.35)));
            alpha *= 0.18 + smoothstep(0.35, 0.9, far) * 0.8 + spot;
            color = vec3(0.42, 0.55, 0.5);
          } else {
            alpha *= (1.0 - far) * (1.0 - far);
            if (vKind > 2.5) color = vec3(0.11, 0.1, 0.07);
          }
          color *= uPale;
          #ifdef USE_FOG
            color = mix(color, fogColor, 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
          #endif
          gl_FragColor = vec4(color, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.next;
    this.next = (i + 1) % COUNT;
    this.kind[i] = kind;
    this.position.set([x, y, z], i * 3);
    this.velocity.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }

  /** @param viewHeight pixels drawn per metre at one metre away. */
  update(seconds: number, pixelsPerMetre: number, surfaceAt: (at: Vector3) => number | null, scratch: Vector3): void {
    this.scale.value = pixelsPerMetre;
    const { position, velocity, look, age, life, size } = this;
    for (let i = 0; i < COUNT; i++) {
      const at = i * 3;
      const old = age[i] = (age[i] as number) + seconds;
      const left = 1 - old / (life[i] as number);
      if (left <= 0) {
        look[at + 1] = 0;
        continue;
      }
      const kind = this.kind[i] as ParticleKind;
      const { fall, slow, grow, alpha, look: kindLook } = KINDS[kind];
      const keep = Math.exp(-slow * seconds);
      velocity[at] = (velocity[at] as number) * keep;
      velocity[at + 1] = ((velocity[at + 1] as number) - fall * seconds) * keep;
      velocity[at + 2] = (velocity[at + 2] as number) * keep;
      for (let k = 0; k < 3; k++) position[at + k] = (position[at + k] as number) + (velocity[at + k] as number) * seconds;
      // Drops end at the surface on the way down, bubbles on the way up.
      if (i % 2 === (Math.round(old * 60) & 1) && (kind === 'bubble' || (kind === 'drop' && (velocity[at + 1] as number) < 0))) {
        const y = position[at + 1] as number;
        const surface = surfaceAt(scratch.set(position[at] as number, y, position[at + 2] as number));
        if (surface === null ? kind === 'bubble' : kind === 'bubble' ? y > surface - 0.02 : y < surface) age[i] = life[i] as number;
      }
      look[at] = (size[i] as number) * (1 + grow * old);
      look[at + 1] = alpha * MathUtils.smoothstep(left, 0, 0.5) * (grow > 0.4 ? MathUtils.smoothstep(old, 0, 0.35) : 1);
      look[at + 2] = kindLook;
    }
    for (const attribute of this.attributes) attribute.needsUpdate = true;
  }
}
