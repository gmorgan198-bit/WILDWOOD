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
  private nearby: Interactable | null = null;

  private constructor(physics: PhysicsWorld, limbs: readonly Limb[], rig: CreatureRig, private readonly input: PlayerInput, preferences: Preferences) {
    this.lighting = addLighting(this.scene);
    this.world = addTestScene(this.scene, createLayout());
    addGrove(this.scene, limbs);
    const index = new LimbIndex(limbs);
    this.movement = new CharacterMovement(physics, new Vector3(0, groundHeight(0, 0) + 0.1, 0), index);
    this.character = new CharacterInterpolator(this.movement);
    this.animator = new CreatureAnimator(rig, physics, index);
    this.scene.add(this.animator.node);
    this.camera = new FollowCamera(physics, preferences);
  }

  static async create(input: PlayerInput, preferences: Preferences): Promise<Game> {
    const layout = createLayout();
    const limbs = layout.limbs.map((limb) => new Limb(limb));
    const [physics, rig] = await Promise.all([PhysicsWorld.create(layout, limbs), CreatureRig.load()]);
    return new Game(physics, limbs, rig, input, preferences);
  }

  step(seconds: number): void {
    this.character.capture();
    const pressed = this.input.readAction();
    if (pressed) this.nearby?.interact(this.movement.position);
    this.movement.step(this.input.readMove(this.camera.yaw, pressed && !this.nearby), seconds);
    this.world.step(seconds);
    this.nearby = this.movement.onTree ? null : nearestInteractable(this.movement.position, this.world.interactables);
  }

  /** Brings visuals up to the current moment, ready to draw. */
  present(alpha: number, seconds: number): void {
    const view = this.character.update(alpha);
    this.world.interpolate(alpha);
    this.animator.update(view, seconds);
    this.camera.update(this.input.readLook(), view, seconds);
    this.lighting.follow(view.position);
    this.input.offerAction(this.nearby?.label ?? this.climbLabel());
    const { active, crouched } = this.movement.branch;
    this.input.offerCrouch(active, crouched);
  }

  private climbLabel(): string | null {
    const { climber, branch } = this.movement;
    if (branch.atTrunk) return 'Climb';
    if (climber.phase === 'hold' || branch.phase === 'hold') return 'Drop';
    return this.movement.canClimb ? 'Climb' : null;
  }
}
