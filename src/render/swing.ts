import {
  CylinderGeometry,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  type Material,
  type Scene,
  Vector3,
} from 'three';
import { wornRock } from './forest/shapes';
import { createGroundGeometry } from '../world/geometry';
import type { Interactable } from '../world/interaction';
import { SWING_FRAME } from '../world/layout';

/** Things to act on. */
export interface Moving {
  readonly interactables: readonly Interactable[];
  step(stepSeconds: number): void;
  interpolate(alpha: number): void;
}

/** The ground. The forest gives it its look. */
export function addGround(scene: Scene): Mesh {
  const ground = new Mesh(createGroundGeometry());
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

/** A stone hanging from a branch laid across two posts, to push. Also shows judder if the frame loop goes wrong. */
export function addSwing(scene: Scene, wood: Material, stone: Material): Moving {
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
  const weight = new Mesh(wornRock(5).scale(0.62, 0.62, 0.62), stone);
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
