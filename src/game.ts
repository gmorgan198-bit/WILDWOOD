import { Scene, Vector3 } from 'three';
import { CreatureAnimator } from './character/animation/creatureAnimator';
import { CreatureRig } from './character/animation/creatureRig';
import { CharacterInterpolator } from './character/character';
import { CharacterMovement } from './character/characterMovement';
import type { Preferences } from './core/preferences';
import type { PlayerInput } from './input/playerInput';
import { PhysicsWorld } from './physics/physicsWorld';
import { FollowCamera } from './render/followCamera';
import { addLighting, type Lighting } from './render/lighting';
import { type Interactable, nearestInteractable } from './world/interaction';
import { createLayout, groundHeight } from './world/layout';
import { addGrove } from './world/groveScene';
import { Limb } from './world/limb';
import { LimbIndex } from './world/limbIndex';
import { createVines, type Vine } from './world/vine';
import { VineMesh } from './world/vineMesh';
import { addTestScene, type TestScene } from './world/testScene';

/** Wires the parts together. Each part does its own work. */
export class Game {
  readonly scene = new Scene();
  readonly camera: FollowCamera;
  readonly character: CharacterInterpolator;
  private readonly movement: CharacterMovement;
  private readonly lighting: Lighting;
  private readonly world: TestScene;
  private readonly animator: CreatureAnimator;
  private readonly vines: VineMesh;
  private nearby: Interactable | null = null;

  private constructor(physics: PhysicsWorld, limbs: readonly Limb[], vines: readonly Vine[], rig: CreatureRig, private readonly input: PlayerInput, preferences: Preferences) {
    this.lighting = addLighting(this.scene);
    this.world = addTestScene(this.scene, createLayout());
    addGrove(this.scene, limbs);
    const index = new LimbIndex(limbs);
    this.vines = new VineMesh(vines);
    this.scene.add(this.vines.mesh);
    this.movement = new CharacterMovement(physics, new Vector3(0, groundHeight(0, 0) + 0.1, 0), index, vines);
    this.character = new CharacterInterpolator(this.movement);
    this.animator = new CreatureAnimator(rig, physics, index);
    this.scene.add(this.animator.node);
    this.camera = new FollowCamera(physics, preferences);
  }

  static async create(input: PlayerInput, preferences: Preferences): Promise<Game> {
    const layout = createLayout();
    const limbs = layout.limbs.map((limb) => new Limb(limb));
    const [physics, rig] = await Promise.all([PhysicsWorld.create(layout, limbs), CreatureRig.load()]);
    return new Game(physics, limbs, createVines(layout.vines, limbs), rig, input, preferences);
  }

  step(seconds: number): void {
    this.character.capture();
    const pressed = this.input.readAction();
    if (pressed) this.nearby?.interact(this.movement.position);
    this.movement.step(this.input.readMove(this.camera.yaw, pressed && !this.nearby), seconds);
    this.world.step(seconds);
    this.nearby = this.movement.onTree || this.movement.swinger.active || this.movement.glider.active ? null : nearestInteractable(this.movement.position, this.world.interactables);
  }

  /** Brings visuals up to the current moment, ready to draw. */
  present(alpha: number, seconds: number): void {
    const view = this.character.update(alpha);
    this.world.interpolate(alpha);
    this.vines.update(alpha);
    this.animator.update(view, seconds);
    this.camera.update(this.input.readLook(), view, seconds);
    this.lighting.follow(view.position);
    this.input.offerAction(this.nearby?.label ?? this.climbLabel());
    const { branch, glider, swinger } = this.movement;
    this.input.offerCrouch(swinger.active ? 'Down' : glider.active ? 'Dive' : branch.active ? 'Crouch' : null, branch.crouched);
  }

  private climbLabel(): string | null {
    const { climber, branch, swinger } = this.movement;
    if (swinger.active) return 'Up';
    if (swinger.offered) return 'Grab';
    if (branch.atTrunk) return 'Climb';
    if (climber.phase === 'hold' || branch.phase === 'hold') return 'Drop';
    return this.movement.canClimb ? 'Climb' : null;
  }
}
