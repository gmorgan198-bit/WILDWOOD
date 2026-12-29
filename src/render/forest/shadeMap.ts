import {
  Camera, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, MaxEquation, Mesh, OneFactor, PlaneGeometry, RedFormat, Scene,
  ShaderMaterial, type Texture, type Vector2, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { cragConfig } from '../../data/rocks';
import { giantRadius } from '../../world/giant';
import type { Giant } from '../../world/forest';
import type { LimbData } from '../../world/limb';
import { GROUND_SIZE, groundHeight, type Tree, type WorldLayout } from '../../world/layout';
import { SLIM } from '../../world/slim';
import type { DaylightUniforms } from '../daylight';

const SIZE = 1024;
/** Most straight pieces of trunk there can be. */
const MOST = 9000;
/** Place and radius of the two ends of each. */
type Ends = [number[], number[]];
const real = (n: number): string => n.toFixed(5);
/** Heights a great trunk is measured at. Between two of them its sides are straight. */
const GIANT = [0, 0.4, 0.9, 1.6, 2.6, 4, 7, 12, 18, 22, 25, 30];

/**
 * Trunk shadows for the wood round the creature: for each place on the ground, the height of the highest
 * trunk between it and the sun. One draw of a small picture, made again as the sun or the creature moves.
 */
export class ShadeMap {
  private readonly target = new WebGLRenderTarget(SIZE, SIZE, { format: RedFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly geometry = new InstancedBufferGeometry();
  /** Every piece of trunk: the first wood's, then those of each piece of the land beyond it. */
  private readonly groups = new Set<Ends>();
  private changed = true;

  constructor(layout: WorldLayout, uSlant: DaylightUniforms['uSlant'], uMiddle: { value: Vector2 }) {
    const quad = new PlaneGeometry(2, 2);
    const { geometry } = this;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setIndex(quad.getIndex());
    for (const name of ['low', 'high']) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(MOST * 4), 4));
    this.groups.add(homeEnds(layout));
    const material = new ShaderMaterial({
      uniforms: { uSlant, uMiddle }, depthTest: false, depthWrite: false, toneMapped: false,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 low, high;
        uniform vec2 uSlant, uMiddle;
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
          gl_Position = vec4((vAt - uMiddle) / ${real(GROUND_SIZE / 2)}, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uMiddle;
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
          vec2 edge = abs(vAt - uMiddle);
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

  /** Whether it must be drawn again though the sun has not moved. */
  get stale(): boolean {
    return this.changed;
  }

  /** The trees, or the middle of the picture, are not what they were. */
  again(): void {
    this.changed = true;
  }

  /** Trees of another piece of the world. What it returns takes them out again. */
  add(giants: readonly Giant[], trees: readonly Tree[], limbs: readonly LimbData[]): () => void {
    const ends: Ends = [[], []];
    addEnds(ends, giants, trees);
    addLimbs(ends, limbs);
    this.groups.add(ends);
    return () => {
      this.groups.delete(ends);
    };
  }

  private gather(): void {
    const { geometry } = this;
    let count = 0;
    const [low, high] = [geometry.getAttribute('low') as InstancedBufferAttribute, geometry.getAttribute('high') as InstancedBufferAttribute];
    for (const [lows, highs] of this.groups) {
      if (count + lows.length / 4 > MOST) break;
      low.array.set(lows, count * 4);
      high.array.set(highs, count * 4);
      count += lows.length / 4;
    }
    geometry.instanceCount = count;
    for (const attribute of [low, high]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * 4);
      attribute.needsUpdate = true;
    }
    this.changed = false;
  }

  render(renderer: WebGLRenderer): void {
    if (this.changed) this.gather();
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
  }
}

/** The crag as a tapering column, a little inside its real sides: height above its foot, and radius. */
const CRAG = [[0, 7.3], [3, 6.3], [6, 5.3], [9, 4.6], [12, 3.6], [13.4, 2.8]] as const;

function addEnds([low, high]: Ends, giants: readonly Giant[], trees: readonly Tree[]): void {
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
}

function addLimbs([low, high]: Ends, limbs: readonly LimbData[]): void {
  for (const { points } of limbs) {
    points.slice(1).forEach((point, i) => {
      low.push(...(points[i] as readonly number[]));
      high.push(...point);
    });
  }
}

/** Every trunk and branch of the first wood. */
function homeEnds({ giants, trees, limbs }: WorldLayout): Ends {
  const ends: Ends = [[], []];
  const [low, high] = ends;
  addEnds(ends, giants, trees);
  addLimbs(ends, limbs);
  const { x, z, sunk } = cragConfig;
  const foot = groundHeight(x, z) - sunk;
  CRAG.slice(1).forEach(([up, radius], i) => {
    const [lower, wider] = CRAG[i] as readonly [number, number];
    low.push(x, foot + lower, z, wider);
    high.push(x, foot + up, z, radius);
  });
  return ends;
}
