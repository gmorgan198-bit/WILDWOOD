import { type AnimationClip, Bone, Mesh, type Object3D, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { creatureConfig } from '../../data/creature';

const turn = new Quaternion();
const parentTurn = new Quaternion();
const boneTurn = new Quaternion();

/** The loaded model and its bones. Bones rest unrotated: X pitches, Y yaws, Z rolls. */
export class CreatureRig {
  readonly bones: readonly Bone[];
  private readonly byName = new Map<string, Bone>();
  private readonly cleanTurns: Quaternion[];
  private readonly cleanPlaces: Vector3[];

  private constructor(readonly model: Object3D, readonly clips: readonly AnimationClip[]) {
    const bones: Bone[] = [];
    model.traverse((node) => {
      if (node instanceof Bone) {
        bones.push(node);
        this.byName.set(node.name, node);
      } else if (node instanceof Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        // Skinned bounds are costly to update, and the hero is always in view.
        node.frustumCulled = false;
      }
    });
    this.bones = bones;
    this.cleanTurns = bones.map((bone) => bone.quaternion.clone());
    this.cleanPlaces = bones.map((bone) => bone.position.clone());
  }

  static async load(): Promise<CreatureRig> {
    const { scene, animations } = await new GLTFLoader().loadAsync(creatureConfig.modelUrl);
    return new CreatureRig(scene, animations);
  }

  bone(name: string): Bone {
    const bone = this.byName.get(name);
    if (!bone) throw new Error(`Creature model has no bone "${name}"`);
    return bone;
  }

  clip(name: string): AnimationClip {
    const clip = this.clips.find((candidate) => candidate.name === name);
    if (!clip) throw new Error(`Creature model has no clip "${name}"`);
    return clip;
  }

  /**
   * The mixer only writes values that changed, so procedural additions must be
   * undone before it runs and its result remembered after.
   */
  restoreClean(): void {
    this.bones.forEach((bone, i) => {
      bone.quaternion.copy(this.cleanTurns[i] as Quaternion);
      bone.position.copy(this.cleanPlaces[i] as Vector3);
    });
  }

  rememberClean(): void {
    this.bones.forEach((bone, i) => {
      (this.cleanTurns[i] as Quaternion).copy(bone.quaternion);
      (this.cleanPlaces[i] as Vector3).copy(bone.position);
    });
  }
}

/** Rotates a bone by a world-space turn and refreshes everything below it. */
export function turnInWorld(bone: Object3D, worldTurn: Quaternion): void {
  bone.getWorldQuaternion(boneTurn);
  setWorldTurn(bone, turn.copy(worldTurn).multiply(boneTurn));
}

export function setWorldTurn(bone: Object3D, worldTurn: Quaternion): void {
  bone.parent?.getWorldQuaternion(parentTurn);
  bone.quaternion.copy(parentTurn.invert()).multiply(worldTurn);
  bone.updateMatrixWorld(true);
}
