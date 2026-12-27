import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';
import { FALL, LOWER, STREAM, UPPER } from '../../data/river';
import { real, type WaterUniforms } from './submerged';

const ACROSS = 14;
const DOWN = 18;
const LIP = STREAM.lip + 0.12;

/** Falling water: two thin sheets following the arc it would really take, one just behind the other. */
export function createWaterfall(shared: WaterUniforms): Mesh {
  const position: number[] = [];
  const uv: number[] = [];
  const sheet: number[] = [];
  const index: number[] = [];
  const height = UPPER - LOWER;
  for (let layer = 0; layer < 2; layer++) {
    const start = layer * (ACROSS + 1) * (DOWN + 1);
    for (let j = 0; j <= DOWN; j++) {
      // Even steps in time, as something falling freely covers more ground each moment.
      const t = j / DOWN;
      for (let i = 0; i <= ACROSS; i++) {
        const side = (i / ACROSS) * 2 - 1;
        const bulge = Math.sin(side * 5 + layer * 2) * 0.05 * t - side * side * 0.12 * (1 - t);
        position.push(
          LIP + (FALL.x - LIP) * t * (layer ? 0.86 : 1) + bulge,
          UPPER + 0.015 - (height + 0.05) * t * t - layer * 0.03,
          FALL.z + side * FALL.halfWidth * (0.84 + 0.16 * t));
        uv.push(side, t);
        sheet.push(layer);
        if (i === ACROSS || j === DOWN) continue;
        const a = start + j * (ACROSS + 1) + i;
        index.push(a, a + 1, a + ACROSS + 1, a + 1, a + ACROSS + 2, a + ACROSS + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setAttribute('sheet', new Float32BufferAttribute(sheet, 1));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    uniforms: { ...UniformsUtils.merge([UniformsLib.fog]), ...shared },
    transparent: true, depthWrite: false, side: DoubleSide, fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float sheet;
      varying vec2 vUv;
      varying float vSheet;
      void main() {
        vUv = uv; vSheet = sheet;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uWaterMap;
      uniform float uTime;
      uniform vec3 uPale;
      varying vec2 vUv;
      varying float vSheet;
      void main() {
        // Measured in falling time, the streaks stretch out as the water speeds up.
        float fall = vUv.y - uTime * ${real(1 / Math.sqrt((2 * height) / 9.81))};
        float side = vUv.x + vSheet * 0.37;
        float broad = texture2D(uWaterMap, vec2(side * 0.42, fall * 0.16)).b;
        float threads = texture2D(uWaterMap, vec2(side * 1.7, fall * 0.24 + broad * 0.06)).b;
        float t = vUv.y;
        float body = broad * 0.5 + threads * 0.75;
        // Clear and glassy at the lip, breaking into white as it goes.
        float white = smoothstep(0.74 - 0.3 * t, 1.0 - 0.16 * t, body);
        float ragged = 1.0 - smoothstep(0.72, 1.0, abs(vUv.x) + (threads - 0.5) * 0.45);
        float alpha = mix(0.24, 0.92, white) * ragged * (1.0 - 0.35 * vSheet) * smoothstep(0.0, 0.06, t);
        vec3 color = mix(vec3(0.15, 0.2, 0.18), vec3(0.6, 0.63, 0.6), white) * uPale * (0.8 + 0.35 * threads);
        #ifdef USE_FOG
          color = mix(color, fogColor, 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
        #endif
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return Object.assign(new Mesh(geometry, material), { renderOrder: 2 });
}
