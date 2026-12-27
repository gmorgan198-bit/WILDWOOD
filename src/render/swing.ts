import {
  Box3,
  BufferGeometry,
  CylinderGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Sphere,
  type Material,
  type Scene,
  Vector3,
} from 'three';
import { wornRock } from './forest/shapes';
import { createGroundGeometry } from '../world/geometry';
import type { Interactable } from '../world/interaction';
import { GROUND_SIZE, SWING_FRAME } from '../world/layout';

/** Things to act on. */
export interface Moving {
  readonly interactables: readonly Interactable[];
  step(stepSeconds: number): void;
  interpolate(alpha: number): void;
}

/** Squares along each side that the ground is drawn in, so what is out of view is left out. */
const TILES = 5;

/** The ground, as one group of tiles that share their points. The forest gives them their look. */
export function addGround(scene: Scene, material: Material): Group {
  const whole = createGroundGeometry();
  const at = whole.getAttribute('position');
  const index = whole.getIndex()?.array ?? [];
  const tiles = Array.from({ length: TILES * TILES }, (): number[] => []);
  const tile = (place: number): number => MathUtils.clamp(Math.floor((place / GROUND_SIZE + 0.5) * TILES), 0, TILES - 1);
  for (let i = 0; i < index.length; i += 3) {
    const corner = index[i] as number;
    (tiles[tile(at.getZ(corner)) * TILES + tile(at.getX(corner))] as number[]).push(corner, index[i + 1] as number, index[i + 2] as number);
  }
  const ground = new Group();
  const point = new Vector3();
  for (const corners of tiles) {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(corners);
    // Round this tile's own points, not all those it shares.
    const box = new Box3();
    for (const corner of corners) box.expandByPoint(point.fromBufferAttribute(at, corner));
    geometry.boundingBox = box;
    geometry.boundingSphere = box.getBoundingSphere(new Sphere());
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    ground.add(mesh);
  }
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
