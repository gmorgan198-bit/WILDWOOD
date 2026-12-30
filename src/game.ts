import { MathUtils, Scene, Vector3, type WebGLRenderer } from 'three';
import { CreatureAnimator } from './character/animation/creatureAnimator';
import { CreatureRig } from './character/animation/creatureRig';
import { CharacterInterpolator } from './character/character';
import { CharacterMovement } from './character/characterMovement';
import { loadPlace, type Place, savePlace } from './core/place';
import type { Preferences } from './core/preferences';
import { daylightConfig, looks, type LookName, type TimeOfDay } from './data/daylight';
import { type Quality, qualityLevels } from './data/forest';
import { movementConfig } from './data/movement';
import { homeConfig } from './data/home';
import { worldConfig } from './data/world';
import { chooseControls } from './input/controls';
import type { PlayerInput } from './input/playerInput';
import { PhysicsWorld } from './physics/physicsWorld';
import { Daylight } from './render/daylight';
import { Finish } from './render/finish';
import { FollowCamera } from './render/followCamera';
import { addLighting, type Lighting } from './render/lighting';
import { Forest } from './render/forest/forest';
import { HomeLights } from './render/forest/homeLights';
import { WaterEffects } from './render/water/waterEffects';
import { Herds } from './render/wildlife/herds';
import { type Interactable, nearestInteractable } from './world/interaction';
import { createLayout, groundHeight, type WorldLayout } from './world/layout';
import { Limb } from './world/limb';
import { LimbIndex } from './world/limbIndex';
import { createStems, type Stems } from './world/stem';
import { River } from './world/river';
import { solidLayer } from './world/solid';
import { type Layer, Stream } from './world/stream';
import { findRoom } from './world/room';
import { WayHome } from './world/wayHome';
import { Wilds, woodsAt } from './world/wild';
import { createVines, type Vine } from './world/vine';
import { VineMesh } from './world/vineMesh';
import { Wildlife } from './wildlife/wildlife';
import { CreatureLook } from './render/creature/creatureLook';
import { addGround, addSwing, type Moving } from './render/swing';

/** Wires the parts together. Each part does its own work. */
export class Game {
  readonly scene = new Scene();
  readonly camera: FollowCamera;
  readonly character: CharacterInterpolator;
  private readonly movement: CharacterMovement;
  readonly daylight = new Daylight();
  private readonly lighting: Lighting;
  /** The light the trunk shadows were last drawn for. */
  private shaded = -1;
  private readonly world: Moving;
  private readonly animator: CreatureAnimator;
  private readonly look: CreatureLook;
  private readonly vines: VineMesh;
  private readonly river = new River();
  private readonly water: WaterEffects;
  private readonly forest: Forest;
  /** What is solid of the land beyond the first wood, and all that is made of it. */
  private readonly solid: Layer;
  private readonly stream: Stream;
  private readonly wildlife: Wildlife;
  private readonly herds: Herds;
  private finish: Finish | null = null;
  private finishing = false;
  private under = false;
  private viewHeight = 1;
  private readonly wayHome = new WayHome();
  private readonly lights: HomeLights;
  private sinceSaved = 0;
  private nearby: Interactable | null = null;

  private constructor(layout: WorldLayout, private readonly physics: PhysicsWorld, limbs: readonly Limb[], stems: Stems, vines: Vine[], rig: CreatureRig, private readonly input: PlayerInput, private readonly preferences: Preferences) {
    this.lighting = addLighting(this.scene, this.daylight);
    const wilds = new Wilds(layout);
    this.forest = new Forest(this.scene, layout, wilds, limbs, this.daylight.uniforms);
    addGround(this.scene, this.forest.ground);
    this.world = addSwing(this.scene, this.forest.wood, this.forest.stone);
    this.look = new CreatureLook(rig.model);
    const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
    this.solid = solidLayer(wilds, physics, index, stems, vines);
    this.vines = new VineMesh(vines);
    this.scene.add(this.vines.mesh);
    this.movement = new CharacterMovement(physics, new Vector3(0, groundHeight(0, 0) + 0.1, 0), index, vines, this.river);
    this.character = new CharacterInterpolator(this.movement);
    this.animator = new CreatureAnimator(rig, physics, index);
    this.scene.add(this.animator.node);
    this.wildlife = new Wildlife(physics, limbs, stems);
    this.herds = new Herds(this.scene, this.wildlife);
    this.water = new WaterEffects(this.scene, layout, wilds, this.river, this.forest.ground, this.animator.node, this.forest.stone, this.daylight, (material) => this.forest.teachPlain(material));
    this.stream = new Stream([this.solid, ...this.forest.wild.layers, this.water.lakes.layer]);
    this.setQuality(preferences.quality);
    this.setTime(preferences.timeOfDay);
    this.forest.shadeAll(this.animator.node, 'creature');
    this.forest.shadeAll(this.scene);
    this.camera = new FollowCamera(physics, preferences);
    this.lights = new HomeLights(this.forest.shared);
    this.scene.add(this.lights.node);
    this.stream.finish(0, 0);
    this.forest.follow(this.movement.position, true);
  }

  static async create(input: PlayerInput, preferences: Preferences): Promise<Game> {
    const layout = createLayout();
    const limbs = layout.limbs.map((limb) => new Limb(limb));
    const stems = createStems(layout);
    const [physics, rig] = await Promise.all([PhysicsWorld.create(layout, limbs, stems), CreatureRig.load()]);
    return new Game(layout, physics, limbs, stems, createVines(layout.vines, limbs), rig, input, preferences);
  }

  /** Work that needs the renderer, done once before play. */
  prepare(renderer: WebGLRenderer): void {
    const { minute } = this.daylight;
    renderer.shadowMap.autoUpdate = false;
    for (const time of Object.keys(looks) as LookName[]) {
      this.daylight.set(daylightConfig.peak[time]);
      this.lighting.update();
      this.lighting.follow(new Vector3());
      this.shade(renderer);
      renderer.shadowMap.needsUpdate = true;
      this.water.capture(renderer, time, this.animator.node, (eye) => this.forest.surround(eye));
    }
    renderer.shadowMap.autoUpdate = true;
    this.daylight.set(minute);
    this.lighting.update();
    this.shade(renderer);
    this.finish = new Finish(renderer, this.forest.shared);
  }

  /** Goes on from where it was last time. Call after `prepare`, which takes its pictures of the first wood. */
  resume(): void {
    const place = loadPlace(movementConfig.worldRadius);
    if (!place) return;
    this.stream.finish(place.x, place.z);
    this.goTo(findRoom(this.physics, place));
  }

  /** Back to the start. False when it is not standing free, as in a tree or in water. */
  goHome(): boolean {
    if (!this.movement.free) return false;
    this.stream.finish(0, 0);
    this.goTo({ x: 0, y: groundHeight(0, 0), z: 0, yaw: 0 });
    this.save();
    return true;
  }

  /** Remembers this place, if it can be stood in. Otherwise the last one is kept. */
  save(): void {
    const { free, position: { x, y, z }, yaw } = this.movement;
    if (free) savePlace({ x, y, z, yaw });
    this.sinceSaved = 0;
  }

  private goTo({ x, y, z, yaw }: Place): void {
    this.movement.moveTo(x, y + 0.02, z, yaw);
    this.character.capture();
    this.camera.face(yaw);
    this.forest.follow(this.movement.position, true);
  }

  setQuality(quality: Quality): void {
    this.forest.setQuality(quality);
    this.stream.again();
    this.look.setLayers(qualityLevels[quality].fur);
    this.lighting.setShadows(...qualityLevels[quality].shadows);
    this.finishing = qualityLevels[quality].finish;
    if (!this.finishing) this.finish?.release();
  }

  setTime(time: TimeOfDay): void {
    this.daylight.keep(time);
  }

  /** Draws the trunk shadows again if the light or the wood has changed. */
  private shade(renderer: WebGLRenderer): void {
    if (this.shaded === this.daylight.changes && !this.forest.shade.stale) return;
    this.shaded = this.daylight.changes;
    this.forest.shade.render(renderer);
  }

  /** @param height of the picture in pixels. */
  resize(aspect: number, height: number): void {
    this.viewHeight = height;
    this.camera.resize(aspect);
    this.forest.resize(height);
    this.lights.resize(height);
    if (this.finishing) this.finish?.resize();
  }

  /** Draws the frame that `present` made ready. */
  draw(renderer: WebGLRenderer): void {
    this.shade(renderer);
    if (this.finishing && this.finish) this.finish.render(this.scene, this.camera.camera, this.under);
    else renderer.render(this.scene, this.camera.camera);
  }

  step(seconds: number): void {
    this.character.capture();
    const pressed = this.input.readAction();
    if (pressed) this.nearby?.interact(this.movement.position);
    // Never runs out onto ground that is not there yet.
    this.stream.ensure(this.solid, this.movement.position.x, this.movement.position.z, worldConfig.reach.sure);
    this.movement.step(this.input.readMove(this.camera.yaw, pressed && !this.nearby), seconds);
    this.world.step(seconds);
    this.sinceSaved += seconds;
    if (this.sinceSaved > homeConfig.every) this.save();
    this.nearby = this.movement.onTree || this.movement.swinger.active || this.movement.glider.active || this.movement.swimmer.active ? null : nearestInteractable(this.movement.position, this.world.interactables);
  }

  /** Brings visuals up to the current moment, ready to draw. */
  present(alpha: number, seconds: number): void {
    const view = this.character.update(alpha);
    this.daylight.update(seconds);
    this.lighting.update(1 + worldConfig.woods.mist * woodsAt(view.position.x, view.position.z).hollow);
    this.world.interpolate(alpha);
    this.vines.update(alpha, view.position);
    this.animator.update(view, seconds);
    this.camera.update(this.input.readLook(), view, seconds);
    const under = this.under = this.water.update(view, this.camera.camera, alpha, seconds, this.viewHeight);
    const { velocity } = this.movement;
    const { budget, rush } = worldConfig;
    this.stream.update(view.position.x, view.position.z, MathUtils.lerp(budget, rush.budget, MathUtils.smoothstep(Math.hypot(velocity.x, velocity.z), ...rush.speeds)), velocity.x, velocity.z);
    this.forest.follow(view.position, this.stream.idle);
    this.lighting.follow(view.position);
    this.forest.update(this.camera.camera, view.position, seconds, under, this.lighting.casts);
    this.wildlife.update(view.position, view.yaw, view.speed / movementConfig.speed.sprint, seconds, this.daylight.now.numbers.awake);
    this.herds.update();
    this.wayHome.update(view.position.x, view.position.z, velocity.x, velocity.z, seconds, this.preferences.homeLights);
    this.lights.update(view.position, this.wayHome.shown, seconds);
    this.look.update(this.camera.camera.position.distanceTo(view.position), view.speed, this.daylight.now.numbers.awake, seconds);
    this.input.show(chooseControls(this.movement, this.nearby !== null));
  }
}
