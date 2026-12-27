import {
  Camera, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, MaxEquation, Mesh, OneFactor, PlaneGeometry, RedFormat, Scene,
  ShaderMaterial, type Texture, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { cragConfig } from '../../data/rocks';
import { giantRadius } from '../../world/giant';
import { GROUND_SIZE, groundHeight, type WorldLayout } from '../../world/layout';
import { SLIM } from '../../world/slim';
import type { DaylightUniforms } from '../daylight';

const SIZE = 1024;
const real = (n: number): string => n.toFixed(5);
/** Heights a great trunk is measured at. Between two of them its sides are straight. */
const GIANT = [0, 0.4, 0.9, 1.6, 2.6, 4, 7, 12, 18, 22, 25, 30];

/**
 * Trunk shadows for the whole wood: for each place on the ground, the height of the highest
 * trunk between it and the sun. One draw of a small picture, made again as the sun moves.
 */
export class ShadeMap {
  private readonly target = new WebGLRenderTarget(SIZE, SIZE, { format: RedFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
  private readonly scene = new Scene();
  private readonly camera = new Camera();

  constructor(layout: WorldLayout, { uSlant }: DaylightUniforms) {
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setIndex(quad.getIndex());
    const [low, high] = parts(layout);
    geometry.setAttribute('low', new InstancedBufferAttribute(new Float32Array(low), 4));
    geometry.setAttribute('high', new InstancedBufferAttribute(new Float32Array(high), 4));
    geometry.instanceCount = low.length / 4;
    const material = new ShaderMaterial({
      uniforms: { uSlant }, depthTest: false, depthWrite: false, toneMapped: false,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 low, high;
        uniform vec2 uSlant;
        varying vec2 vAt;
        flat varying vec4 vEnds, vSizes;
        void main() {
          // Each piece of trunk slides along the ground to where its shadow falls.
          vec2 a = low.xz - uSlant * low.y, b = high.xz - uSlant * high.y;
          vec2 way = b - a;
          float far = length(way);
          way = far > 0.0001 ? way / far : vec2(1.0, 0.0);
          float wide = max(low.w, high.w) + ${real((GROUND_SIZE / SIZE) * 1.5)};
          vAt = (a + b) * 0.5 + way * position.x * (far * 0.5 + wide) + vec2(-way.y, way.x) * position.y * wide;
          vEnds = vec4(a, b);
          vSizes = vec4(low.y, high.y, low.w, high.w);
          gl_Position = vec4(vAt / ${real(GROUND_SIZE / 2)}, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        flat varying vec4 vEnds, vSizes;
        void main() {
          const float TEXEL = ${real(GROUND_SIZE / SIZE)};
          vec2 way = vEnds.zw - vEnds.xy, off = vAt - vEnds.xy;
          float far = max(length(way), 0.0001), along = dot(off, way) / (far * far);
          float near = clamp(along, 0.0, 1.0);
          float radius = max(mix(vSizes.z, vSizes.w, near), TEXEL * 0.75);
          float inside = clamp((radius - distance(off, way * near)) / TEXEL + 0.4, 0.0, 1.0);
          // The trunk is round, so the ground is shaded by a place a little further up it.
          float aside = length(off - way * along);
          float further = sqrt(max(radius * radius - aside * aside, 0.0)) / far * (vSizes.y < vSizes.x ? -1.0 : 1.0);
          float height = mix(vSizes.x, vSizes.y, clamp(along + further, 0.0, 1.0));
          // Nothing at the very edge, as that is what everything beyond it sees.
          vec2 edge = abs(vAt);
          inside *= step(max(edge.x, edge.y), ${real(GROUND_SIZE / 2)} - TEXEL * 1.5);
          gl_FragColor = vec4(clamp(height / 40.0, 0.0, 1.0) * inside, 0.0, 0.0, 1.0);
        }`,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  get texture(): Texture {
    return this.target.texture;
  }

  render(renderer: WebGLRenderer): void {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
  }
}

/** The crag as a tapering column, a little inside its real sides: height above its foot, and radius. */
const CRAG = [[0, 7.3], [3, 6.3], [6, 5.3], [9, 4.6], [12, 3.6], [13.4, 2.8]] as const;

/** Every trunk and branch as straight pieces: place and radius of the two ends of each. */
function parts({ giants, trees, limbs }: WorldLayout): [number[], number[]] {
  const [low, high]: [number[], number[]] = [[], []];
  for (const { x, y, z, radius, tall } of giants) {
    const at = (up: number): number[] => [x, y + up * tall, z, giantRadius(0.6, up) * radius];
    GIANT.slice(1).forEach((up, i) => {
      low.push(...at(GIANT[i] as number));
      high.push(...at(up));
    });
  }
  for (const { x, y, z, scale } of trees) {
    low.push(x, y, z, SLIM.radius * scale);
    high.push(x, y + SLIM.height * scale, z, SLIM.radius * scale * 0.2);
  }
  for (const { points } of limbs) {
    points.slice(1).forEach((point, i) => {
      low.push(...(points[i] as readonly number[]));
      high.push(...point);
    });
  }
  const { x, z, sunk } = cragConfig;
  const foot = groundHeight(x, z) - sunk;
  CRAG.slice(1).forEach(([up, radius], i) => {
    const [lower, wider] = CRAG[i] as readonly [number, number];
    low.push(x, foot + lower, z, wider);
    high.push(x, foot + up, z, radius);
  });
  return [low, high];
}
