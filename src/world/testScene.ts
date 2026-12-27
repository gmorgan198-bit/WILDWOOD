import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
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
import { createGroundGeometry, createRockGeometry } from './geometry';
import type { Interactable } from './interaction';
import { SWING_FRAME, TRUNK, type WorldLayout } from './layout';

/** Throwaway visuals for testing movement. */
export interface TestScene {
  readonly ground: Mesh;
  readonly interactables: readonly Interactable[];
  step(stepSeconds: number): void;
  interpolate(alpha: number): void;
}

export function addTestScene(scene: Scene, layout: WorldLayout): TestScene {
  const ground = new Mesh(
    createGroundGeometry(),
    new MeshStandardMaterial({ color: 0x4c4a31, roughness: 1 }),
  );
  ground.receiveShadow = true;
  scene.add(ground);
  addTrees(scene, layout);
  addRocks(scene, layout);
  addCourse(scene, layout);
  return { ground, ...addSwing(scene) };
}

function addTrees(scene: Scene, { trees }: WorldLayout): void {
  const trunk = new CylinderGeometry(TRUNK.top, TRUNK.bottom, TRUNK.height, 10);
  trunk.translate(0, TRUNK.height / 2 - 0.1, 0);
  const crown = new ConeGeometry(1.7, 5.5, 12, 4);
  crown.translate(0, 6.2, 0);
  const trunks = instanced(trunk, new MeshStandardMaterial({ color: 0x4d3d2f, roughness: 0.95 }), trees.length);
  const crowns = instanced(crown, new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), trees.length);

  const placer = new Object3D();
  const tint = new Color();
  trees.forEach((tree, i) => {
    placer.position.set(tree.x, tree.y, tree.z);
    placer.rotation.set(0, tree.yaw, 0);
    placer.scale.setScalar(tree.scale);
    placer.updateMatrix();
    trunks.setMatrixAt(i, placer.matrix);
    crowns.setMatrixAt(i, placer.matrix);
    crowns.setColorAt(i, tint.setHSL(0.25 + tree.tint * 0.07, 0.24, 0.17 + tree.tint * 0.07));
  });
  scene.add(trunks, crowns);
}

function addRocks(scene: Scene, { rocks }: WorldLayout): void {
  const mesh = instanced(createRockGeometry(), stone(), rocks.length);
  const placer = new Object3D();
  rocks.forEach((rock, i) => {
    placer.position.set(rock.x, rock.y, rock.z);
    placer.rotation.set(...rock.turn);
    placer.scale.set(...rock.size);
    placer.updateMatrix();
    mesh.setMatrixAt(i, placer.matrix);
  });
  scene.add(mesh);
}

function addCourse(scene: Scene, { blocks, logs }: WorldLayout): void {
  const placer = new Object3D();
  const slabs = instanced(new BoxGeometry(1, 1, 1), stone(), blocks.length);
  blocks.forEach((block, i) => {
    placer.position.set(...block.position);
    placer.rotation.set(block.pitch, 0, 0);
    placer.scale.set(...block.size);
    placer.updateMatrix();
    slabs.setMatrixAt(i, placer.matrix);
  });
  const lying = new CylinderGeometry(1, 1, 1, 14);
  lying.rotateZ(Math.PI / 2);
  const trunks = instanced(lying, new MeshStandardMaterial({ color: 0x57442f, roughness: 0.95 }), logs.length);
  logs.forEach((log, i) => {
    placer.position.set(...log.position);
    placer.rotation.set(0, log.yaw, 0);
    placer.scale.set(log.length, log.radius, log.radius);
    placer.updateMatrix();
    trunks.setMatrixAt(i, placer.matrix);
  });
  scene.add(slabs, trunks);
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

function stone(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: 0x6c6e67, roughness: 0.9, flatShading: true });
}

function instanced(geometry: BufferGeometry, material: Material, count: number): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
