import {
  Color, CubeCamera, type FogExp2, HalfFloatType, InstancedMesh, LinearMipmapLinearFilter, MathUtils, Mesh, MeshStandardMaterial,
  Object3D, type PerspectiveCamera, type Scene, Vector3, type Vector4, WebGLCubeRenderTarget, type WebGLRenderer,
} from 'three';
import type { CharacterView } from '../../character/character';
import { LAKES } from '../../data/lakes';
import { FALL, LOWER, RIVER } from '../../data/river';
import { swimmingConfig } from '../../data/swimming';
import { waterLook as look } from '../../data/water';
import { wornRock } from '../forest/shapes';
import type { LookName } from '../../data/daylight';
import type { Daylight } from '../daylight';
import type { WorldLayout } from '../../world/layout';
import type { River } from '../../world/river';
import type { Wilds } from '../../world/wild';
import { Beams } from './beams';
import { Drifters } from './drifters';
import { Lakes } from './lakes';
import { Particles } from './particles';
import { createRiverSurface, type Reflections, type RiverSurface } from './riverSurface';
import { dryLevel, submerge, type WaterUniforms } from './submerged';
import { createWaterfall } from './waterfall';
import { createWaterTexture } from './waterTexture';

const random = (from: number, to: number): number => from + Math.random() * (to - from);

/** Everything seen in and around the water. Reads the character's state; never changes it. */
export class WaterEffects {
  private readonly node = new Object3D();
  private readonly shared: WaterUniforms;
  private readonly surface: RiverSurface;
  readonly lakes: Lakes;
  /** What there is only at the river. */
  private readonly there = new Object3D();
  private readonly particles: Particles;
  /** What the river mirrors at each time of day. */
  private readonly mirrored = new Map<LookName, Reflections>();
  private readonly drifters: Drifters;
  /** How soaked the creature is, up to what height, and the water level round it. */
  private readonly wet = { value: 0 };
  private readonly wetHeight = { value: 0 };
  private readonly levelHere = { value: dryLevel };
  private readonly below = { river: new Color(look.under.fog), lake: new Color(look.lake.fog) };
  private readonly beams: Beams;
  private inLake = false;
  private cameraDepth = 0;
  private readonly fog: FogExp2;
  private splashesSeen = 0;
  private strokeSeen = 0;
  private readonly tail = new Vector3();
  private nextRipple = 0;
  private wasActive = false;
  private untilRipple = 0;
  private untilBreath = 1;
  private owedMist = 0;
  private owedDrips = 0;
  private owedTrail = 0;
  private readonly body = new Vector3();
  private readonly head = new Vector3();
  private readonly scratch = new Vector3();

  /** @param ground patched so its river bed looks right. @param creature likewise, and gets wet. @param teach gives a material the light of the wood. */
  constructor(private readonly scene: Scene, layout: WorldLayout, wilds: Wilds, private readonly river: River, ground: MeshStandardMaterial, creature: Object3D, stone: MeshStandardMaterial, private readonly daylight: Daylight, teach: (material: MeshStandardMaterial) => void) {
    this.shared = { ...daylight.uniforms, uWaterMap: { value: createWaterTexture() }, uTime: { value: 0 }, uCameraUnder: { value: 0 } };
    this.particles = new Particles(daylight.uniforms.uPale);
    this.fog = scene.fog as FogExp2;
    submerge(ground, this.shared, { bed: true });
    creature.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      for (const material of [node.material].flat()) {
        if (material instanceof MeshStandardMaterial) submerge(material, this.shared, { level: this.levelHere, wet: { amount: this.wet, height: this.wetHeight } });
      }
    });
    this.surface = createRiverSurface(this.shared);
    this.drifters = new Drifters(river);
    this.lakes = new Lakes(wilds, this.shared, stone, this.surface, teach);
    this.beams = new Beams(this.shared);
    scene.add(this.beams.mesh);
    this.there.add(this.surface.mesh, createWaterfall(this.shared));
    this.node.add(this.there, this.lakes.node, this.particles.points, this.drifters.leaves, this.drifters.motes);
    scene.add(this.node, this.createRocks(layout, stone));
  }

  private createRocks({ riverRocks }: WorldLayout, stone: MeshStandardMaterial): InstancedMesh {
    // A copy, taught what the forest's own stone was taught, then about water.
    const material = stone.clone();
    material.onBeforeCompile = stone.onBeforeCompile;
    material.customProgramCacheKey = stone.customProgramCacheKey;
    submerge(material, this.shared, { level: { value: LOWER } });
    const mesh = new InstancedMesh(wornRock(7), material, riverRocks.length);
    const placer = new Object3D();
    riverRocks.forEach((rock, i) => {
      placer.position.set(rock.x, rock.y, rock.z);
      placer.rotation.set(...rock.turn);
      placer.scale.set(...rock.size);
      placer.updateMatrix();
      mesh.setMatrixAt(i, placer.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** Pictures the surroundings from the water at one time of day, for its reflections. Moving things are not in them. */
  capture(renderer: WebGLRenderer, time: LookName, hide: Object3D, surround: (eye: Vector3) => void): void {
    this.node.visible = hide.visible = false;
    const [pool, bend] = look.probes.map(([x, z]) => {
      const target = new WebGLCubeRenderTarget(look.reflection, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
      const eye = new CubeCamera(0.1, 90, target);
      eye.position.set(x as number, LOWER + 0.35, z as number);
      surround(eye.position);
      eye.update(renderer, this.scene);
      return target.texture;
    });
    this.node.visible = hide.visible = true;
    if (pool && bend) this.mirrored.set(time, { pool, bend });
  }

  /** Returns whether the camera is under water. */
  update(view: CharacterView, camera: PerspectiveCamera, alpha: number, seconds: number, viewHeight: number): boolean {
    this.shared.uTime.value = this.river.time - (1 - alpha) / 60;
    const under = this.placeCamera(camera);
    this.shared.uCameraUnder.value = under ? 1 : 0;
    this.beams.update(camera.position, under && this.inLake ? camera.position.y + this.cameraDepth : null);
    if (under) {
      const { fog, density } = this.inLake ? { fog: this.below.lake, density: look.lake.density } : { fog: this.below.river, density: look.under.density };
      this.fog.color.copy(fog).multiply(this.daylight.uniforms.uPale.value);
      if (this.inLake) this.fog.color.multiplyScalar(Math.exp(-look.lake.dim * this.cameraDepth));
      this.fog.density = density;
      (this.scene.background as Color).copy(this.fog.color);
    }
    const { from, to, part } = this.daylight.between;
    const [before, after] = [this.mirrored.get(from), this.mirrored.get(to)];
    if (before && after) this.surface.setReflections(before, after, part);

    const eye = camera.position;
    const river = Math.min(...RIVER.map(({ x, z }) => Math.hypot(x - eye.x, z - eye.z)));
    const lake = Math.min(...LAKES.map(({ x, z, radius }) => Math.hypot(x - eye.x, z - eye.z) - radius));
    const close = Math.min(river, lake) < look.range;
    this.there.visible = river < 90;
    this.particles.points.visible = this.drifters.leaves.visible = close;
    this.soak(view, seconds);
    if (!close && this.wet.value === 0) return under;

    this.body.set(0, 0.26, 0).applyQuaternion(view.attitude).add(view.root);
    this.head.set(0, 0.3, 0.42).applyQuaternion(view.attitude).add(view.root);
    this.disturb(view, seconds);
    this.breathe(view, seconds);
    this.mist(camera, seconds);
    this.drifters.update(view, seconds, camera.position, under);
    const pixels = viewHeight / (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2));
    this.particles.update(seconds, pixels, (at) => this.river.read(at.x, at.y - 0.05, at.z)?.surface ?? null, this.scratch);
    return under;
  }

  /** Whether the camera is under water. It is never left cutting the surface in half. */
  private placeCamera({ position }: PerspectiveCamera): boolean {
    const water = this.river.read(position.x, position.y - look.cameraGap * 2, position.z);
    if (!water) return false;
    const over = position.y - water.surface;
    if (over > look.cameraGap) return false;
    const under = over < 0;
    this.inLake = water.lake;
    this.cameraDepth = Math.max(-over, 0);
    if (over > -look.cameraGap) position.y = water.surface + (under ? -look.cameraGap : look.cameraGap);
    return under;
  }

  private soak(view: CharacterView, seconds: number): void {
    const { swim } = view;
    this.levelHere.value = swim.wading > 0 ? swim.surface : dryLevel;
    // Wading wets the legs, floating the body, and only going under the whole of it.
    const reached = swim.wading <= 0 ? 0 : swim.under > 0.3 ? 1 : swim.wading + 0.03;
    if (reached >= this.wetHeight.value) this.wetHeight.value = reached;
    if (reached > 0) this.wet.value = MathUtils.damp(this.wet.value, 1, 8, seconds);
    else {
      this.wet.value = Math.max(this.wet.value - seconds / look.wet.drySeconds, 0);
      if (this.wet.value === 0) this.wetHeight.value = 0;
    }
  }

  private ripple(x: number, z: number, strength: number): void {
    const ring = this.surface.ripples[this.nextRipple] as Vector4;
    this.nextRipple = (this.nextRipple + 1) % this.surface.ripples.length;
    ring.set(x, z, this.shared.uTime.value, strength);
  }

  private splash(x: number, y: number, z: number, speed: number, forward: Vector3): void {
    const { particles } = this;
    const drops = Math.round(MathUtils.clamp(speed * 13, 3, 110));
    for (let i = 0; i < drops; i++) {
      const turn = random(0, Math.PI * 2);
      const out = random(0.15, 0.5) * Math.min(speed, 7) * 0.55;
      particles.emit('drop', x + Math.sin(turn) * 0.13, y + 0.02, z + Math.cos(turn) * 0.13,
        Math.sin(turn) * out + forward.x * 0.2, random(0.3, 0.85) * Math.min(speed, 8) * 0.62, Math.cos(turn) * out + forward.z * 0.2,
        random(0.007, 0.02) * (1 + speed * 0.04), 1.6);
    }
    if (speed > 2.5) for (let i = 0; i < 7; i++) particles.emit('mist', x + random(-0.2, 0.2), y + 0.1, z + random(-0.2, 0.2), random(-0.6, 0.6), random(0.3, 1), random(-0.6, 0.6), random(0.4, 0.7), 1);
    this.ripple(x, z, MathUtils.clamp(speed * 0.16, 0.06, 0.6));
  }

  /** Rings, splashes, trails and drips from the creature's own movement. */
  private disturb(view: CharacterView, seconds: number): void {
    const { swim } = view;
    const { body, particles, scratch } = this;
    const forward = scratch.set(Math.sin(view.yaw), 0, Math.cos(view.yaw)).multiplyScalar(view.speed);
    if (swim.splashes !== this.splashesSeen) {
      this.splashesSeen = swim.splashes;
      this.splash(body.x, swim.surface, body.z, swim.splashSpeed, forward);
      if (swim.splashSpeed > 2) {
        for (let i = 0; i < Math.min(swim.splashSpeed * 7, 60); i++) {
          particles.emit('bubble', body.x + random(-0.2, 0.2), swim.surface - random(0.1, 0.5), body.z + random(-0.2, 0.2),
            random(-0.5, 0.5) + forward.x * 0.4, random(-3, -0.5), random(-0.5, 0.5) + forward.z * 0.4, random(0.01, 0.034), random(0.8, 2.2));
        }
      }
    }
    const atSurface = swim.wading > 0 && swim.under < 0.5;
    // Bursting out of the water throws some up with it.
    if (this.wasActive && !swim.active && view.verticalSpeed > 2) this.splash(body.x, swim.surface, body.z, view.verticalSpeed * 0.7, forward);
    this.wasActive = swim.active;

    this.untilRipple -= seconds * (0.5 + view.speed);
    if (atSurface && this.untilRipple <= 0) {
      this.untilRipple = swim.active ? 0.55 : 0.4;
      this.ripple(body.x, body.z, 0.035 + Math.min(view.speed, 3) * 0.035);
      // Legs splashing through the shallows.
      if (!swim.active && view.speed > 0.8) {
        for (let i = 0; i < view.speed * 2.2; i++) particles.emit('drop', body.x + random(-0.12, 0.12), swim.surface + 0.01, body.z + random(-0.2, 0.2), forward.x * random(0.2, 0.8) + random(-0.4, 0.4), random(0.5, 0.9 + view.speed * 0.3), forward.z * random(0.2, 0.8) + random(-0.4, 0.4), random(0.01, 0.024), 1.2);
      }
    }
    // Each time the tail sweeps through the middle it flicks the surface, or leaves bubbles behind it.
    const beat = Math.floor((swim.stroke - swimmingConfig.stroke.lag / (Math.PI * 2)) * 2 + 0.5) & 1;
    if (swim.active && beat !== this.strokeSeen && swim.effort > 0.45) {
      const side = beat ? 1 : -1;
      const tail = this.tail.set(atSurface ? 0.1 * side : 0, 0.05, -0.75).applyQuaternion(view.attitude);
      const [px, py, pz] = [body.x + tail.x, body.y + tail.y, body.z + tail.z];
      for (let i = 0; i < 4 * swim.effort; i++) {
        if (atSurface) particles.emit('drop', px, swim.surface + 0.01, pz, forward.x * 0.3 + random(-0.4, 0.4), random(0.4, 1), forward.z * 0.3 + random(-0.4, 0.4), random(0.009, 0.02), 1);
        else particles.emit('bubble', px, py, pz, random(-0.2, 0.2), 0, random(-0.2, 0.2), random(0.007, 0.018), random(0.8, 1.8));
      }
    }
    this.strokeSeen = beat;

    // Swimming close over the bed lifts silt.
    this.owedTrail += swim.under > 0.5 && view.speed > 0.8 ? seconds * 7 : 0;
    while (this.owedTrail > 1) {
      this.owedTrail--;
      if (Math.random() < 0.5) particles.emit('silt', body.x + random(-0.1, 0.1), body.y - 0.25, body.z + random(-0.1, 0.1), -forward.x * 0.1, 0.05, -forward.z * 0.1, random(0.1, 0.22), 2);
    }
    // Dripping dry.
    this.owedDrips += swim.wading > 0 ? 0 : seconds * look.wet.drips * this.wet.value ** 5;
    while (this.owedDrips > 1) {
      this.owedDrips--;
      const at = scratch.set(random(-0.09, 0.09), random(0.08, 0.2), random(-0.32, 0.36)).applyQuaternion(view.attitude).add(view.root);
      particles.emit('drop', at.x, at.y, at.z, Math.sin(view.yaw) * view.speed * 0.8, 0, Math.cos(view.yaw) * view.speed * 0.8, random(0.007, 0.013), 0.16);
    }
  }

  /** A few bubbles from the nose, now and then. */
  private breathe({ swim, speed }: CharacterView, seconds: number): void {
    if (swim.under < 0.6) return;
    this.untilBreath -= seconds;
    if (this.untilBreath > 0) return;
    this.untilBreath = random(1.1, 2.6) / (1 + speed * 0.2);
    const { x, y, z } = this.head;
    for (let i = 0; i < 6; i++) this.particles.emit('bubble', x + random(-0.02, 0.02), y + i * 0.012, z + random(-0.02, 0.02), random(-0.12, 0.12), random(0, 0.3), random(-0.12, 0.12), random(0.008, 0.026), random(1.5, 3.5));
  }

  private mist({ position }: PerspectiveCamera, seconds: number): void {
    const far = Math.hypot(position.x - FALL.x, position.z - FALL.z);
    if (far > 32) return;
    this.owedMist += seconds * (far < 18 ? 15 : 8);
    while (this.owedMist > 1) {
      this.owedMist--;
      const z = FALL.z + random(-1, 1) * FALL.halfWidth * 1.15;
      if (Math.random() < 0.55) this.particles.emit('mist', FALL.x + random(-0.5, 0.2), LOWER + random(0.1, 0.5), z, random(-1.1, 0.1), random(0.2, 0.9), random(-0.5, 0.5), random(0.8, 1.5), random(2, 3.4));
      else this.particles.emit('drop', FALL.x + random(-0.3, 0.2), LOWER + 0.03, z, random(-1.6, 0.4), random(0.8, 2.3), random(-0.8, 0.8), random(0.012, 0.028), 0.9);
    }
  }
}
