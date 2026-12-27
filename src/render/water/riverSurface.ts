import {
  BufferGeometry, type CubeTexture, DoubleSide, Float32BufferAttribute, MathUtils, Mesh, ShaderMaterial,
  UniformsLib, UniformsUtils, Vector4,
} from 'three';
import { FALL, LOWER, RIVER_ROCKS, STREAM, UPPER, WAVES } from '../../data/river';
import { waterLook as look } from '../../data/water';
import { groundHeight } from '../../world/layout';
import { River } from '../../world/river';
import { real, vec3, type WaterUniforms } from './submerged';

const CELL = 0.42;
/** The surface carries on under the bank this far, so the bank always hides its edge. */
const OVERLAP = 0.5;

/** Foam that is always there: round rocks, in fast shallow water, and under the falls. */
function foamAt(x: number, z: number, depth: number, speed: number, upper: boolean): number {
  let foam = MathUtils.smoothstep(speed, 1.05, 2) * 0.5 + MathUtils.smoothstep(speed, 0.5, 1) * (1 - MathUtils.smoothstep(depth, 0.1, 0.45)) * 0.35;
  if (upper) return Math.max(foam, MathUtils.smoothstep(-x, -STREAM.lip - 1.1, -STREAM.lip) * 0.75);
  for (const rock of RIVER_ROCKS) {
    const [sx, , sz] = rock.size;
    const off = Math.hypot(x - rock.x, z - rock.z) - (sx + sz) * 0.36;
    foam = Math.max(foam, (1 - MathUtils.smoothstep(off, 0.05, 0.75)) * (0.35 + Math.min(speed, 1.2) * 0.5));
  }
  const fall = Math.hypot(x - FALL.x, Math.max(Math.abs(z - FALL.z) - FALL.halfWidth, 0));
  return Math.min(Math.max(foam, 1 - MathUtils.smoothstep(fall, 0.6, 3.4)), 1);
}

function createSurfaceGeometry(river: River): BufferGeometry {
  const position: number[] = [];
  const depths: number[] = [];
  const flows: number[] = [];
  const foams: number[] = [];
  const index: number[] = [];
  const sheet = (left: number, right: number, back: number, front: number, level: number): void => {
    const across = Math.ceil((right - left) / CELL);
    const down = Math.ceil((front - back) / CELL);
    const known = new Map<number, number>();
    const wet = (x: number, z: number): boolean => river.read(x, level, z) !== null;
    const nearWater = (x: number, z: number): boolean => wet(x, z)
      || wet(x + OVERLAP, z) || wet(x - OVERLAP, z) || wet(x, z + OVERLAP) || wet(x, z - OVERLAP);
    const point = (ix: number, iz: number): number => {
      const key = iz * (across + 1) + ix;
      const found = known.get(key);
      if (found !== undefined) return found;
      const x = left + ((right - left) * ix) / across;
      const z = back + ((front - back) * iz) / down;
      const at = river.read(x, level, z);
      const [fx, fz] = at ? [at.flowX, at.flowZ] : [0, 0];
      const depth = level - groundHeight(x, z);
      const made = position.length / 3;
      position.push(x, level, z);
      depths.push(depth);
      flows.push(fx, fz);
      foams.push(foamAt(x, z, depth, Math.hypot(fx, fz), level === UPPER));
      known.set(key, made);
      return made;
    };
    for (let iz = 0; iz < down; iz++) {
      for (let ix = 0; ix < across; ix++) {
        const x = left + ((right - left) * (ix + 0.5)) / across;
        const z = back + ((front - back) * (iz + 0.5)) / down;
        if (!nearWater(x, z)) continue;
        const [a, b, c, d] = [point(ix, iz), point(ix, iz + 1), point(ix + 1, iz + 1), point(ix + 1, iz)];
        index.push(a, b, d, b, c, d);
      }
    }
  };
  sheet(-43, 33, -37, -14, LOWER);
  sheet(STREAM.lip, STREAM.spring + STREAM.springHalf + OVERLAP, STREAM.z - 3.4, STREAM.z + 3.4, UPPER);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('depth', new Float32BufferAttribute(depths, 1));
  geometry.setAttribute('flow', new Float32BufferAttribute(flows, 2));
  geometry.setAttribute('foam', new Float32BufferAttribute(foams, 1));
  geometry.setIndex(index);
  return geometry;
}

const wave = WAVES.map(({ height, length, turn, speed }) => {
  const k = (Math.PI * 2) / length;
  return `turn = ${real(k)} * (dot(p, vec2(${real(Math.cos(turn))}, ${real(Math.sin(turn))})) - ${real(speed)} * uTime);
    lift += ${real(height)} * sin(turn);
    slope += ${real(height * k)} * cos(turn) * vec2(${real(Math.cos(turn))}, ${real(Math.sin(turn))});`;
}).join('\n');

const [broad, fine] = look.normals.scales;
const [strong, weak] = look.normals.strength;

export interface Reflections { readonly pool: CubeTexture; readonly bend: CubeTexture }

export interface RiverSurface {
  readonly mesh: Mesh;
  readonly ripples: readonly Vector4[];
  /** Pictures by the pool and by the bend, at the times of day before and after now. @param part of the way between. */
  setReflections(before: Reflections, after: Reflections, part: number): void;
}

/** The moving surface: waves, two scrolling ripple patterns carried by the current, reflections and foam. */
export function createRiverSurface(shared: WaterUniforms): RiverSurface {
  const ripples = Array.from({ length: look.ripples.count }, () => new Vector4(0, 0, -99, 0));
  const own = UniformsUtils.merge([UniformsLib.fog, { uPool: { value: null }, uBend: { value: null }, uNextPool: { value: null }, uNextBend: { value: null }, uPart: { value: 0 } }]);
  const material = new ShaderMaterial({
    uniforms: { ...own, ...shared, uRipples: { value: ripples } },
    transparent: true, depthWrite: false, side: DoubleSide, fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float depth, foam;
      attribute vec2 flow;
      uniform float uTime;
      varying vec3 vAt;
      varying vec2 vFlow, vSlope;
      varying float vDepth, vFoam;
      void main() {
        vec2 p = position.xz, slope = vec2(0.0);
        float lift = 0.0, turn;
        ${wave}
        vAt = position + vec3(0.0, lift, 0.0);
        vFlow = flow; vSlope = slope; vDepth = depth; vFoam = foam;
        vec4 mvPosition = viewMatrix * vec4(vAt, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uWaterMap;
      uniform samplerCube uPool, uBend, uNextPool, uNextBend;
      uniform float uTime, uCameraUnder, uPart;
      uniform vec3 uGlint, uPale;
      uniform vec4 uRipples[${look.ripples.count}];
      varying vec3 vAt;
      varying vec2 vFlow, vSlope;
      varying float vDepth, vFoam;

      vec2 slopeAt(vec2 uv) { return texture2D(uWaterMap, uv).rg * 2.0 - 1.0; }

      void main() {
        // Two copies carried by the current, each fading out before it stretches too far.
        float beat = uTime / ${real(look.normals.flowSeconds)};
        float a = fract(beat), b = fract(beat + 0.5);
        float mixed = abs(a * 2.0 - 1.0);
        vec2 carry = vFlow * ${real(look.normals.flowSeconds)};
        vec2 pa = vAt.xz - carry * (a - 0.5), pb = vAt.xz - carry * (b - 0.5) + 3.7;
        vec2 drift = uTime * vec2(0.021, 0.034);
        vec2 slope = vSlope;
        float quick = length(vFlow);
        float rough = 0.55 + 0.6 * min(quick, 2.0);
        slope += mix(slopeAt(pa / ${real(broad)} + drift), slopeAt(pb / ${real(broad)} + drift), mixed) * ${real(strong)} * rough;
        slope += mix(slopeAt(pa.yx / ${real(fine)} - drift * 1.7), slopeAt(pb.yx / ${real(fine)} - drift * 1.7), mixed) * ${real(weak)} * rough;
        float crest = 0.0;
        for (int i = 0; i < ${look.ripples.count}; i++) {
          vec4 ring = uRipples[i];
          float age = uTime - ring.z;
          if (age > ${real(look.ripples.seconds)} || age < 0.0) continue;
          vec2 away = vAt.xz - ring.xy;
          float far = length(away) + 0.001;
          float off = far - age * ${real(look.ripples.speed)} - 0.06;
          float fade = 1.0 - age / ${real(look.ripples.seconds)};
          float ringed = exp(-off * off * 26.0 / (1.0 + age)) * fade * fade * ring.w;
          slope += away / far * cos(off * 24.0) * ringed;
          crest += ringed * smoothstep(0.35, 0.0, age);
        }
        vec3 toEye = cameraPosition - vAt;
        float distanceToEye = length(toEye);
        toEye /= distanceToEye;
        // Ripples too small to see far off would only sparkle.
        slope *= mix(1.0, 0.35, smoothstep(6.0, 30.0, distanceToEye)) * mix(0.35, 1.0, smoothstep(0.02, 0.4, abs(toEye.y)));
        vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

        vec3 color;
        float alpha;
        if (cameraPosition.y > vAt.y) {
          vec3 bounce = reflect(-toEye, normal);
          bounce.y = max(abs(bounce.y), 0.09);
          float up = smoothstep(2.0, 12.0, vAt.x);
          vec3 seen = mix(textureCube(uBend, bounce, 1.2).rgb, textureCube(uPool, bounce, 1.2).rgb, up);
          vec3 next = mix(textureCube(uNextBend, bounce, 1.2).rgb, textureCube(uNextPool, bounce, 1.2).rgb, up);
          seen = mix(seen, next, uPart);
          float facing = max(dot(toEye, normal), 0.0);
          float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
          float glint = pow(max(dot(normal, normalize(toEye + uSun)), 0.0), 900.0);
          color = seen * mirror + uGlint * glint * 0.8;
          alpha = min(mirror + glint * 0.8, 1.0);
        } else {
          // From below: the sky through a round window overhead, a dim mirror beyond it.
          float window = smoothstep(0.58, 0.76, dot(-toEye, normal) + 0.03);
          color = mix(${vec3(look.scatter)} * 1.4, vec3(0.36, 0.44, 0.4), window) * uPale;
          alpha = mix(0.92, 0.7, window);
          color *= alpha;
        }

        // Foam: lace carried along, thicker where there is more of it.
        float shore = 1.0 - smoothstep(0.015, 0.085, vDepth);
        float lace = mix(texture2D(uWaterMap, pa * 0.62).b, texture2D(uWaterMap, pb * 0.62).b, mixed);
        float fineLace = mix(texture2D(uWaterMap, pa * 1.9).b, texture2D(uWaterMap, pb * 1.9).b, mixed);
        float amount = clamp(vFoam + shore * (0.12 + 0.3 * min(quick, 1.0)) + crest * 1.6, 0.0, 1.0);
        float foam = smoothstep(1.0 - amount * 0.85, 1.32 - amount * 0.6, lace * 0.62 + fineLace * 0.5) * smoothstep(0.0, 0.12, amount);
        vec3 lit = uPale * vec3(0.5, 0.53, 0.5) * (0.8 + 0.3 * normal.y);
        alpha = alpha + foam * 0.88 * (1.0 - alpha);
        color = mix(color, lit, foam * 0.88);

        // No edge where the water runs out.
        float edge = smoothstep(0.0, 0.05, vDepth);
        #ifdef USE_FOG
          float haze = (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
          color = mix(color, hazeTint() * alpha, haze);
        #endif
        // Blending wants the colour on its own, not already thinned.
        gl_FragColor = vec4(color / max(alpha, 0.001), alpha * edge);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return {
    mesh: Object.assign(new Mesh(createSurfaceGeometry(new River()), material), { renderOrder: 1 }),
    ripples,
    setReflections(before, after, part) {
      const values = { uPool: before.pool, uBend: before.bend, uNextPool: after.pool, uNextBend: after.bend, uPart: part };
      for (const [name, value] of Object.entries(values)) (material.uniforms[name] as { value: unknown }).value = value;
    },
  };
}
