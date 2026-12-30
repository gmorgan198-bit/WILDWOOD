import {
  AdditiveBlending, BackSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderChunk,
  ShaderMaterial, SphereGeometry, UniformsLib, UniformsUtils,
} from 'three';
import { forestConfig as config } from '../../data/forest';
import { ON_MAP, type WoodUniforms } from './woodLight';

const vec3 = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(5)).join(', ')})`;
const real = (n: number): string => n.toFixed(5);

/**
 * Haze that glows towards the sun, and a natural grade. Taught to every material by changing the
 * pieces of shader that three.js builds them from, so nothing extra is drawn. Call before drawing.
 */
export function installAtmosphere(): void {
  ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogAt;\n#endif';
  ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = -mvPosition.z; vFogAt = mvPosition.xyz;\n#endif';
  ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      uniform vec3 fogColor, uSun, uHazeGlow;
      uniform float uLit;
      varying float vFogDepth;
      varying vec3 vFogAt;
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #else
        uniform float fogNear, fogFar;
      #endif
      /** Haze seen along this line of sight. Thick fog is water, which has no sun in it. */
      vec3 hazeTint() {
        vec3 along = normalize((vec4(vFogAt, 0.0) * viewMatrix).xyz);
        float toward = max(dot(along, uSun), 0.0);
        #ifdef FOG_EXP2
          float air = 1.0 - smoothstep(0.08, 0.12, fogDensity);
        #else
          float air = 1.0;
        #endif
        float glow = (pow(toward, 5.0) * 0.4 + pow(toward, 28.0) * 0.6) * air;
        // Water is lighter towards the surface and darker below.
        float up = 1.0 + (1.0 - air) * (along.y > 0.0 ? along.y * 0.9 : along.y * 0.45);
        return fogColor * up * mix(1.0, 0.72 + 0.4 * toward * uLit, air) + uHazeGlow * glow;
      }
    #endif`;
  ShaderChunk.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeTint(), fogFactor);
    #endif`;
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */ `
    vec3 CustomToneMapping(vec3 color) {
      color = ACESFilmicToneMapping(color);
      float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
      // Dull colours gain the most, so nothing already bright turns garish.
      float most = max(color.r, max(color.g, color.b)), least = min(color.r, min(color.g, color.b));
      float dull = 1.0 - (most - least) / max(most, 0.001);
      color = max(mix(vec3(light), color, ${real(config.grade.colour)} + ${real(config.grade.muted)} * dull), 0.0);
      // Deeper shade, then cool shadows and golden highlights.
      color *= mix(1.0, smoothstep(-0.12, 0.32, light), ${real(config.grade.contrast)} * 2.0);
      return color * mix(${vec3(config.grade.shade)}, ${vec3(config.grade.glow)}, smoothstep(0.0, 0.45, light));
    }`);
}

/** Sky seen through the leaves, and the sun with its rays. Trunks in front of it cut it off. */
export function createSky(wood: WoodUniforms): Mesh {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: true,
    uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), ...wood },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vAlong;
      void main() {
        vAlong = position;
        vec4 mvPosition = vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uNoise;
      uniform vec3 uZenith, uFarTrees, uDisc;
      uniform float uMoon, uStars;
      varying vec3 vAlong;
      void main() {
        vec3 along = normalize(vAlong);
        vec3 sun = uSun;
        float air = 1.0 - smoothstep(0.08, 0.12, fogDensity);
        vec3 color = mix(hazeTint(), uZenith, smoothstep(0.0, 0.42, along.y) * 0.85 * air);
        // The wood goes on: far trunks, and leaves closing overhead with gaps between.
        float round = atan(along.z, along.x) / 6.28318;
        float posts = texture2D(uNoise, vec2(round * 3.0, 0.31 + along.y * 0.02)).g * 0.6 + texture2D(uNoise, vec2(round * 7.0, 0.77)).g * 0.4;
        float crowns = texture2D(uNoise, vec2(round * 4.0, along.y * 1.1)).b * 0.6 + texture2D(uNoise, vec2(round * 13.0, along.y * 3.3)).b * 0.4;
        float closed = max(smoothstep(0.42, 0.52, posts) * 0.8, smoothstep(0.7, 0.56, crowns + 0.1 - along.y * 0.16) * smoothstep(-0.02, 0.16, along.y));
        color = mix(color, mix(hazeTint(), uFarTrees, smoothstep(0.0, 0.7, along.y) * 0.5 + 0.38), closed * air);
        // Rays spread from the disc like light through a small gap.
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), sun));
        vec3 over = cross(sun, side);
        vec2 off = vec2(dot(along, side), dot(along, over));
        float far = length(off), turn = atan(off.y, off.x);
        float rays = pow(abs(cos(turn * 4.0 + 0.4)), 26.0) + 0.6 * pow(abs(cos(turn * 7.0 + 1.1)), 40.0);
        float star = exp(-far * 38.0) * 5.0 + rays * exp(-far * 13.0) * 0.9 + exp(-far * 7.0) * 0.5;
        float ahead = step(0.0, dot(along, sun)) * air;
        color += uDisc * star * ahead;
        if (uStars > 0.01) {
          // A few in every hundred small boxes of sky hold a star.
          vec3 box = floor(along * 95.0), within = fract(along * 95.0) - 0.5;
          float luck = fract(sin(dot(box, vec3(12.9, 78.2, 37.7))) * 43758.5);
          color += vec3(0.75, 0.85, 1.0) * step(0.982, luck) * smoothstep(0.24, 0.03, length(within)) * fract(luck * 91.0) * 1.3
            * (1.0 - closed) * smoothstep(0.05, 0.3, along.y) * uStars * air;
        }
        if (uMoon > 0.0) {
          float face = 0.75 + 0.25 * texture2D(uNoise, off * 5.0 + 0.3).r;
          color = mix(color, vec3(0.95, 1.0, 1.08) * face * 1.5, smoothstep(0.034, 0.031, far) * ahead * uMoon);
          color += vec3(0.45, 0.62, 1.0) * (exp(-far * 9.0) * 0.16 + exp(-far * 30.0) * 0.25) * ahead * uMoon;
        }
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return Object.assign(new Mesh(new SphereGeometry(140, 24, 12), material), { frustumCulled: false, renderOrder: -1 });
}

/** Sunbeams standing in the haze wherever the trees let the light through. One draw call. */
export function createShafts(wood: WoodUniforms): Mesh {
  const { spacing, length, width } = config.shafts;
  const quad = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setIndex(quad.getIndex());
  const cells: number[] = [];
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) cells.push(x, z);
  geometry.setAttribute('cell', new InstancedBufferAttribute(new Float32Array(cells), 2));
  geometry.instanceCount = cells.length / 2;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2,
    uniforms: { ...wood },
    vertexShader: /* glsl */ `
      attribute vec2 cell;
      uniform sampler2D uShade;
      uniform vec3 uSun;
      uniform float uBeamStrength;
      ${ON_MAP}
      varying vec2 vPart;
      varying float vBright;
      varying vec3 vBeamAt;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 4375.85); }
      void main() {
        vec3 sun = uSun;
        // The middle of the grid is ahead of the camera, where beams can be seen.
        vec3 ahead = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
        vec2 home = floor(cameraPosition.xz / ${real(spacing)} + ahead.xz * 2.5) + cell;
        float a = hash(home), b = hash(home + 7.7), c = hash(home + 3.1);
        vec2 foot = (home + vec2(a, b)) * ${real(spacing)};
        float blocked = texture2D(uShade, onMap(foot)).r * 40.0;
        vec3 at = vec3(foot.x, -1.0, foot.y) + sun * (position.y + 0.5) * ${real(length)} * (0.8 + 0.5 * c);
        vec3 toEye = cameraPosition - at;
        float far = length(toEye);
        vec3 across = normalize(cross(sun, toEye));
        at += across * position.x * mix(${real(width[0])}, ${real(width[1])}, b) * 2.0;
        vBeamAt = at;
        vPart = vec2(position.x * 2.0, position.y + 0.5);
        float toward = max(dot(-toEye / far, sun), 0.0);
        vBright = uBeamStrength * step(0.35, c) * (1.0 - smoothstep(6.0, 14.0, blocked))
          * smoothstep(2.5, 7.0, far) * (1.0 - smoothstep(20.0, 34.0, far)) * (0.25 + 1.3 * toward * toward);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        // Nothing to draw: fold it away.
        if (vBright < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShade;
      uniform float uAdded;
      uniform vec2 uSlant;
      ${ON_MAP}
      uniform vec3 uBeam;
      varying vec2 vPart;
      varying float vBright;
      varying vec3 vBeamAt;
      float open(vec2 off) {
        vec2 foot = vBeamAt.xz - uSlant * vBeamAt.y + off;
        return 1.0 - smoothstep(-0.5, 1.5, texture2D(uShade, onMap(foot)).r * 40.0 - vBeamAt.y);
      }
      void main() {
        // No beam in the shade of a trunk, so none can cut through one.
        float clear = (open(vec2(0.0)) + open(vec2(0.3, -0.3)) + open(vec2(-0.3, 0.3))) / 3.0;
        float soft = 1.0 - vPart.x * vPart.x;
        float streak = 0.75 + 0.25 * sin(vPart.x * 9.0 + vBright * 90.0);
        float ends = smoothstep(0.0, 0.25, vPart.y) * (1.0 - smoothstep(0.55, 1.0, vPart.y));
        gl_FragColor = vec4(uBeam * uAdded * vBright * soft * soft * streak * ends * clear * clear, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return Object.assign(new Mesh(geometry, material), { frustumCulled: false, renderOrder: 3 });
}
