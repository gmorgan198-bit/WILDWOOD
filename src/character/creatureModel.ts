import { type Material, Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { creatureConfig } from '../data/creature';

/** The visible creature. Holds no movement or game state. */
export class CreatureModel {
  private constructor(
    readonly root: Object3D,
    private readonly poses: readonly Object3D[],
  ) {
    this.showPose(0);
  }

  static async load(): Promise<CreatureModel> {
    const { scene } = await new GLTFLoader().loadAsync(creatureConfig.modelUrl);
    const materials = new Set<Material>();
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = true;
      node.receiveShadow = true;
      materials.add(node.material as Material);
    });
    for (const material of materials) {
      if (material.name === creatureConfig.membrane.material) glowFromBelow(material);
    }
    const poses = creatureConfig.poses.map(({ node }) => {
      const pose = scene.getObjectByName(node);
      if (!pose) throw new Error(`Creature model has no "${node}" pose`);
      return pose;
    });
    return new CreatureModel(scene, poses);
  }

  get poseCount(): number {
    return this.poses.length;
  }

  showPose(index: number): void {
    this.poses.forEach((pose, i) => {
      pose.visible = i === index;
    });
  }
}

/** Cheap stand-in for daylight passing through thin skin. */
function glowFromBelow(material: Material): void {
  const strength = creatureConfig.membrane.translucency.toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float worldUp = (vec4(normal, 0.0) * viewMatrix).y;
      totalEmissiveRadiance += diffuseColor.rgb * ${strength} * (1.0 - smoothstep(-0.7, 0.1, worldUp));`,
    );
  };
}
