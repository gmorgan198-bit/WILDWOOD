import {
  DepthTexture, HalfFloatType, type IUniform, LinearFilter, Matrix4, NearestFilter, NoBlending, type PerspectiveCamera, RGBAFormat, type Scene, ShaderMaterial,
  UnsignedIntType, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { finishConfig as config } from '../data/finish';
import { forestConfig, SUN } from '../data/forest';
import { GROUND_SIZE } from '../world/layout';
import { slant, sunlight, type WoodUniforms } from './forest/woodLight';

const real = (n: number): string => n.toFixed(5);
const vec3 = (v: readonly number[]): string => `vec3(${v.map(real).join(', ')})`;
const sunward = vec3(SUN.clone().normalize().toArray());

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Distance ahead of the eye, and places, from the depth picture. */
const DEPTH = /* glsl */ `
  uniform highp sampler2D uDepth;
  uniform vec2 uPlanes, uSpread;
  float ahead(vec2 uv) {
    float d = texture2D(uDepth, uv).r;
    return uPlanes.x * uPlanes.y / (uPlanes.y - d * (uPlanes.y - uPlanes.x));
  }
  vec3 seenAt(vec2 uv) { float z = ahead(uv); return vec3((uv * 2.0 - 1.0) * uSpread * z, -z); }
  /** Noise that averages out over any few neighbours. */
  float grain(vec2 at) { return fract(52.9829 * fract(dot(at, vec2(0.06711, 0.00584)))); }`;

/**
 * Draws the scene to a picture first, then adds what can only be known once it is whole: soft shade
 * where surfaces meet, light hanging in the air, and a little glow. Used by the settings that ask for it.
 */
export class Finish {
  private readonly picture: WebGLRenderTarget;
  private readonly shade: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly air: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly glow: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly shared: Record<string, IUniform>;
  private readonly passes: Record<'shade' | 'shadeBlur' | 'air' | 'airBlur' | 'bright' | 'glowBlur' | 'finish', FullScreenQuad>;
  private readonly spread = new Vector2();
  private readonly planes = new Vector2();
  private readonly world = new Matrix4();
  private readonly eye = new Vector3();
  private readonly size = new Vector2();

  constructor(private readonly renderer: WebGLRenderer, wood: WoodUniforms) {
    const target = (filter: typeof LinearFilter | typeof NearestFilter = LinearFilter): WebGLRenderTarget =>
      new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer: false });
    const depth = new DepthTexture(4, 4, UnsignedIntType);
    this.picture = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4, depthTexture: depth });
    this.shade = [target(), target()];
    this.air = [target(), target()];
    this.glow = [target(), target()];
    this.shared = {
      uDepth: { value: depth }, uPlanes: { value: this.planes }, uSpread: { value: this.spread }, uWorld: { value: this.world }, uEye: { value: this.eye },
    };
    const pass = (fragmentShader: string, uniforms: Record<string, IUniform> = {}, toneMapped = false): FullScreenQuad =>
      new FullScreenQuad(new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.shared, ...uniforms }, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped }));
    const picture = { value: this.picture.texture };
    this.passes = {
      shade: pass(shadeShader),
      shadeBlur: pass(blurShader(4, 1.3, 0.12), { uFrom: { value: null }, uStep: { value: new Vector2() } }),
      air: pass(airShader, wood),
      airBlur: pass(blurShader(5, 1.5, 0.5), { uFrom: { value: null }, uStep: { value: new Vector2() } }),
      bright: pass(brightShader, { uPicture: picture, uTexel: { value: new Vector2() } }),
      glowBlur: pass(glowBlurShader, { uFrom: { value: null }, uStep: { value: new Vector2() } }),
      finish: pass(finishShader, {
        uPicture: picture, uShade: { value: this.shade[0].texture }, uAir: { value: this.air[0].texture }, uGlow: { value: this.glow[0].texture }, uOpen: { value: 1 },
      }, true),
    };
  }

  /** Matches the size of the picture on the screen. */
  resize(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    const share = (part: number): [number, number] => [Math.max(Math.ceil(x * part), 1), Math.max(Math.ceil(y * part), 1)];
    this.picture.setSize(x, y);
    for (const target of this.shade) target.setSize(...share(config.shade.scale));
    for (const target of this.air) target.setSize(...share(config.air.scale));
    for (const target of this.glow) target.setSize(...share(0.25));
  }

  /** Frees the memory while a lighter setting is used. */
  release(): void {
    for (const target of [this.picture, ...this.shade, ...this.air, ...this.glow]) target.dispose();
  }

  /** @param under whether the eye is under water, which has light of its own. */
  render(scene: Scene, camera: PerspectiveCamera, under: boolean): void {
    const { renderer, passes } = this;
    renderer.setRenderTarget(this.picture);
    renderer.render(scene, camera);
    this.planes.set(camera.near, camera.far);
    const tall = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    this.spread.set(tall * camera.aspect, tall);
    this.world.copy(camera.matrixWorld);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (!under) {
      this.draw(passes.shade, this.shade[0]);
      this.blur(passes.shadeBlur, this.shade);
      this.draw(passes.air, this.air[0]);
      this.blur(passes.airBlur, this.air);
    }
    uniform(passes.bright, 'uTexel').value.set(1 / this.picture.width, 1 / this.picture.height);
    this.draw(passes.bright, this.glow[0]);
    this.blur(passes.glowBlur, this.glow);
    this.blur(passes.glowBlur, this.glow, 2.6);
    uniform(passes.finish, 'uOpen').value = under ? 0 : 1;
    this.draw(passes.finish, null);
  }

  private draw(pass: FullScreenQuad, target: WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(target);
    pass.render(this.renderer);
  }

  /** Across, then up and down, back into the first of the two. */
  private blur(pass: FullScreenQuad, [first, second]: [WebGLRenderTarget, WebGLRenderTarget], wide = 1): void {
    const step = uniform(pass, 'uStep').value as Vector2;
    uniform(pass, 'uFrom').value = first.texture;
    step.set(wide / first.width, 0);
    this.draw(pass, second);
    uniform(pass, 'uFrom').value = second.texture;
    step.set(0, wide / first.height);
    this.draw(pass, first);
  }
}

const uniform = (pass: FullScreenQuad, name: string): IUniform => (pass.material as ShaderMaterial).uniforms[name] as IUniform;

/** How closed in each place is: by things a hand away, and by things a pace away. Distance goes in green. */
const shadeShader = /* glsl */ `
  varying vec2 vUv;
  ${DEPTH}
  void main() {
    vec3 at = seenAt(vUv);
    float far = -at.z;
    if (far > ${real(config.shade.far)}) { gl_FragColor = vec4(1.0, far, 0.0, 1.0); return; }
    // The flatter side of each pair of neighbours gives the way the surface faces.
    vec2 texel = 1.0 / vec2(textureSize(uDepth, 0)) * 1.5;
    vec3 l = at - seenAt(vUv - vec2(texel.x, 0.0)), r = seenAt(vUv + vec2(texel.x, 0.0)) - at;
    vec3 d = at - seenAt(vUv - vec2(0.0, texel.y)), u = seenAt(vUv + vec2(0.0, texel.y)) - at;
    vec3 normal = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
    float turn = grain(gl_FragCoord.xy) * 6.28318;
    float closed = 0.0;
    const int LOOKS = ${config.shade.looks};
    for (int i = 0; i < LOOKS; i++) {
      float part = (float(i) + 0.5) / float(LOOKS);
      float angle = turn + float(i) * 2.39996;
      float radius = mix(${real(config.shade.reach[0])}, ${real(config.shade.reach[1])}, part * part);
      vec2 off = vec2(cos(angle), sin(angle)) * min(radius / far, 0.35) / uSpread * 0.5;
      vec3 to = seenAt(vUv + off) - at;
      float apart = dot(to, to);
      // Only what stands up out of the surface, and is near enough to matter.
      closed += max(dot(to, normal) / sqrt(apart + 0.0001) - 0.12, 0.0) * smoothstep(radius * 2.4, radius * 0.6, sqrt(apart));
    }
    float open = pow(max(1.0 - closed / float(LOOKS) * 2.1, 0.0), ${real(config.shade.strength)});
    gl_FragColor = vec4(mix(open, 1.0, smoothstep(${real(config.shade.far * 0.4)}, ${real(config.shade.far)}, far)), far, 0.0, 1.0);
  }`;

/** Smooths, but never across the edge of something nearer or further off. Distance is in the last part used. */
const blurShader = (reach: number, width: number, keep: number): string => /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uFrom;
  uniform vec2 uStep;
  void main() {
    vec4 middle = texture2D(uFrom, vUv);
    vec4 sum = middle;
    float all = 1.0;
    for (int i = 1; i <= ${reach}; i++) {
      float share = exp(-float(i * i) / ${real(reach * reach * 0.5)});
      for (int side = -1; side <= 1; side += 2) {
        vec4 other = texture2D(uFrom, vUv + uStep * float(i * side) * ${real(width)});
        float same = share * exp(-abs(other.g - middle.g) / (${real(keep)} * (0.3 + middle.g * 0.12)));
        sum += other * same;
        all += same;
      }
    }
    gl_FragColor = vec4(sum.r / all, middle.g, 0.0, 1.0);
  }`;

/** Walks along each line of sight adding up the sunlight in the air, through the real gaps between trunks and leaves. */
const airShader = /* glsl */ `
  varying vec2 vUv;
  uniform mat4 uWorld;
  uniform vec3 uEye;
  ${DEPTH}
  ${sunlight(1)}
  /** Only the wider gaps between the leaves let a beam through that stands out in the air. */
  float beam(vec3 at) {
    vec2 foot = at.xz - ${slant} * at.y;
    float clear = 1.0 - smoothstep(0.0, 1.5, texture2D(uShade, foot / ${real(GROUND_SIZE)} + 0.5).r * 40.0 - at.y);
    vec2 drift = vec2(sin(uWind * 0.31), cos(uWind * 0.23)) * 0.0035;
    float gaps = texture2D(uNoise, foot * 0.034 + drift).b * 0.55 + texture2D(uNoise, foot * 0.13 - drift * 2.6).b * 0.45;
    return clear * (0.015 + smoothstep(0.545, 0.6, gaps));
  }
  void main() {
    vec3 seen = seenAt(vUv);
    vec3 ray = (uWorld * vec4(seen, 0.0)).xyz;
    float whole = length(ray);
    ray /= whole;
    float reach = min(whole, ${real(config.air.far)});
    const int STEPS = ${config.air.steps};
    float start = grain(gl_FragCoord.xy), light = 0.0, before = 0.0;
    for (int i = 0; i < STEPS; i++) {
      // Short steps near by, long ones far off.
      float part = (float(i) + start) / float(STEPS);
      float along = reach * part * part;
      vec3 at = uEye + ray * along;
      float sun = beam(at);
      // Thicker near the ground, and drifting.
      float thick = exp(-max(at.y, 0.0) * 0.075) * (0.65 + 0.7 * texture2D(uNoise, at.xz * 0.021 + vec2(at.y * 0.03 + uWind * 0.004, uWind * 0.003)).r);
      light += sun * thick * exp(-along * 0.05) * (along - before);
      before = along;
    }
    float toward = max(dot(ray, ${sunward}), 0.0);
    gl_FragColor = vec4(light * (0.2 + 0.6 * toward * toward + 0.3 * pow(toward, 8.0)), min(whole, 200.0), 0.0, 1.0);
  }`;

const brightShader = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uPicture;
  uniform vec2 uTexel;
  void main() {
    vec3 sum = vec3(0.0);
    float all = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 color = min(texture2D(uPicture, vUv + (vec2(float(i % 2), float(i / 2)) * 2.0 - 1.0) * uTexel).rgb, 12.0);
      // One very bright dot must not flicker.
      float share = 1.0 / (1.0 + max(color.r, max(color.g, color.b)));
      sum += color * share;
      all += share;
    }
    vec3 color = sum / all;
    if (!(dot(color, vec3(1.0)) < 10000.0)) color = vec3(0.0);
    float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor = vec4(color * smoothstep(${real(config.glow.from[0])}, ${real(config.glow.from[1])}, light), 1.0);
  }`;

const glowBlurShader = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uFrom;
  uniform vec2 uStep;
  void main() {
    vec3 sum = texture2D(uFrom, vUv).rgb * 0.227;
    sum += (texture2D(uFrom, vUv + uStep * 1.385).rgb + texture2D(uFrom, vUv - uStep * 1.385).rgb) * 0.3162;
    sum += (texture2D(uFrom, vUv + uStep * 3.231).rgb + texture2D(uFrom, vUv - uStep * 3.231).rgb) * 0.0703;
    gl_FragColor = vec4(sum, 1.0);
  }`;

const finishShader = /* glsl */ `
  #include <common>
  varying vec2 vUv;
  uniform sampler2D uPicture, uShade, uAir, uGlow;
  uniform float uOpen;
  ${DEPTH}
  /** From the small picture, the parts at the same distance as this dot. */
  float fitted(sampler2D from, float far) {
    vec2 size = vec2(textureSize(from, 0));
    vec2 at = vUv * size - 0.5, base = floor(at), part = at - base;
    float sum = 0.0, all = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 corner = vec2(float(i % 2), float(i / 2));
      vec2 here = texture2D(from, (base + corner + 0.5) / size).rg;
      vec2 near = mix(1.0 - part, part, corner);
      float share = (near.x * near.y + 0.02) / (0.02 + abs(here.g - far) / max(far, 0.2));
      sum += here.r * share;
      all += share;
    }
    return sum / all;
  }
  void main() {
    vec3 color = texture2D(uPicture, vUv).rgb;
    if (!(dot(color, vec3(1.0)) < 10000.0)) color = vec3(0.0);
    float far = ahead(vUv);
    if (uOpen > 0.5) {
      float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
      // Full sun is hardly shaded. What is shaded turns warm, as if lit by its neighbours.
      float open = mix(fitted(uShade, far), 1.0, smoothstep(0.35, 1.6, light) * 0.6);
      color *= pow(vec3(open), ${vec3(config.shade.tint)});
      vec2 across = (vUv * 2.0 - 1.0) * uSpread;
      color += ${vec3(config.air.colour)} * fitted(uAir, far * length(vec3(across, 1.0))) * ${real(config.air.strength * forestConfig.light.strength)};
    }
    color += texture2D(uGlow, vUv).rgb * ${vec3(config.glow.colour)} * ${real(config.glow.strength)};
    vec2 off = vUv - 0.5;
    color *= 1.0 - dot(off, off) * ${real(config.vignette)};
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Less than one step of colour: keeps smooth haze from showing bands.
    gl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;
