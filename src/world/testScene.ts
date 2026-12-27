import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  type Scene,
  Vector3,
} from 'three';
import { createGroundGeometry } from './geometry';
import type { Interactable } from './interaction';
import { SWING_FRAME, type WorldLayout } from './layout';

/** The ground, and the parts of the first test scene still in use. */
export interface TestScene {
  readonly ground: Mesh;
  readonly interactables: readonly Interactable[];
  step(stepSeconds: number): void;
  interpolate(alpha: number): void;
}

export function addTestScene(scene: Scene): TestScene {
  // The forest gives it its look.
  const ground = new Mesh(createGroundGeometry());
  ground.receiveShadow = true;
  scene.add(ground);
  return { ground, ...addSwing(scene) };
}

/** The movement course, in the stone the forest gives it. */
export function addCourse(scene: Scene, { blocks }: WorldLayout, stone: Material): void {
  const placer = new Object3D();
  const slabs = instanced(new BoxGeometry(1, 1, 1), stone, blocks.length);
  blocks.forEach((block, i) => {
    placer.position.set(...block.position);
    placer.rotation.set(block.pitch, 0, 0);
    placer.scale.set(...block.size);
    placer.updateMatrix();
    slabs.setMatrixAt(i, placer.matrix);
  });
  scene.add(slabs);
}

/** A hanging weight to push. Also shows judder if the frame loop goes wrong. */
function addSwing(scene: Scene): Omit<TestScene, 'ground'> {
  const wood = new MeshStandardMaterial({ color: 0x6a5139, roughness: 0.85 });
  const beam = new Mesh(new CylinderGeometry(0.1, 0.1, 4, 10), wood);
  beam.rotation.z = Math.PI / 2;
  beam.position.y = 4;
  const posts = [-1.9, 1.9].map((x) => {
    const post = new Mesh(new CylinderGeometry(0.12, 0.16, 4.2, 10), wood);
    post.position.set(x, 2, 0);
    return post;
  });
  const swing = new Object3D();
  swing.position.y = 4;
  const rope = new Mesh(new CylinderGeometry(0.025, 0.025, 3.2, 6), new MeshStandardMaterial({ color: 0x8b7a58 }));
  rope.position.y = -1.6;
  const weight = new Mesh(new IcosahedronGeometry(0.3, 4), new MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.6 }));
  weight.position.y = -3.4;
  swing.add(rope, weight);
  for (const mesh of [beam, ...posts, rope, weight]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  const frame = new Object3D();
  frame.position.set(SWING_FRAME.x, 0, SWING_FRAME.z);
  frame.add(beam, ...posts, swing);
  scene.add(frame);

  let angle = 0.25;
  let previousAngle = angle;
  let velocity = 0;
  const push: Interactable = {
    label: 'Push',
    position: new Vector3(SWING_FRAME.x, 0.5, SWING_FRAME.z),
    radius: 1.7,
    interact: (from) => {
      velocity += from.z > SWING_FRAME.z ? 1.6 : -1.6;
    },
  };
  return {
    interactables: [push],
    step(stepSeconds) {
      previousAngle = angle;
      velocity -= ((9.81 / 3.4) * Math.sin(angle) + velocity * 0.12) * stepSeconds;
      angle += velocity * stepSeconds;
    },
    interpolate(alpha) {
      swing.rotation.x = MathUtils.lerp(previousAngle, angle, alpha);
    },
  };
}

function instanced(geometry: BufferGeometry, material: Material, count: number): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
