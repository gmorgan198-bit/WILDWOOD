import { AdditiveBlending, BufferAttribute, BufferGeometry, MathUtils, Points, ShaderMaterial, type Vector3 } from 'three';
import { homeConfig } from '../../data/home';
import { groundHeight } from '../../world/layout';
import type { WoodUniforms } from './woodLight';

const { count, gap, first, drift, sway, high, size, colour, strength } = homeConfig.lights;

/** A few warm lights that drift towards home, just ahead of the creature. One draw, and none when they are gone. */
export class HomeLights {
  readonly node: Points;
  private readonly geometry = new BufferGeometry();
  private readonly half = { value: 400 };
  private clock = 0;

  constructor({ uAdded }: WoodUniforms) {
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    this.geometry.setAttribute('shine', new BufferAttribute(new Float32Array(count), 1));
    this.node = new Points(this.geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uAdded, uHalf: this.half },
      vertexShader: /* glsl */ `
        attribute float shine;
        uniform float uHalf;
        varying float vShine;
        void main() {
          vec4 at = modelViewMatrix * vec4(position, 1.0);
          vShine = shine * smoothstep(0.4, 1.2, -at.z);
          gl_PointSize = clamp(${size.toFixed(3)} * 2.0 * projectionMatrix[1][1] * uHalf / max(-at.z, 0.1), 2.0, 90.0);
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAdded;
        varying float vShine;
        void main() {
          vec2 at = gl_PointCoord * 2.0 - 1.0;
          float soft = max(1.0 - dot(at, at), 0.0);
          gl_FragColor = vec4(vec3(${colour.map((part) => part.toFixed(3)).join(', ')}) * (soft * soft * soft * 0.55 + smoothstep(0.86, 1.0, soft) * 1.6) * vShine * uAdded * ${strength.toFixed(2)}, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.node.frustumCulled = false;
    this.node.renderOrder = 3;
    this.node.visible = false;
  }

  /** @param height of the picture in pixels. */
  resize(height: number): void {
    this.half.value = height / 2;
  }

  /** @param shown how much they are there, 0 to 1. */
  update({ x, y, z }: Vector3, shown: number, seconds: number): void {
    this.node.visible = shown > 0;
    if (!this.node.visible) return;
    this.clock += seconds;
    const far = Math.hypot(x, z);
    const [outX, outZ] = [x / far, z / far];
    // Kept by their distance from home, so that they stay in their places as the creature runs along them.
    const [place, shine] = [this.geometry.getAttribute('position') as BufferAttribute, this.geometry.getAttribute('shine') as BufferAttribute];
    const start = Math.floor((far - first + this.clock * drift) / gap);
    const reach = count * gap;
    for (let i = 0; i < count; i++) {
      const own = start - i;
      const from = own * gap - this.clock * drift;
      const ahead = far - from;
      const aside = Math.sin(own * 2.1 + this.clock * 0.5) * sway;
      const [px, pz] = [outX * from + outZ * aside, outZ * from - outX * aside];
      const up = MathUtils.lerp(high[0], high[1], 0.5 + 0.5 * Math.sin(own * 1.3 + this.clock * 0.8));
      // Level with a creature in the trees or the air when close, and down to the ground further on.
      const ground = groundHeight(px, pz);
      place.setXYZ(i, px, Math.max(ground, MathUtils.lerp(Math.max(y, ground), ground, MathUtils.smoothstep(ahead, first, reach * 0.8))) + up, pz);
      shine.setX(i, shown * MathUtils.smoothstep(ahead, first, first + 1.2) * (1 - MathUtils.smoothstep(ahead, reach * 0.55, reach)) * (0.7 + 0.3 * Math.sin(this.clock * 1.7 + own * 2.7)));
    }
    place.needsUpdate = shine.needsUpdate = true;
  }
}
