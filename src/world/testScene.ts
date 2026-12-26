import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  type BufferGeometry,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  type Scene,
} from 'three';

/** Throwaway geometry that proves lighting, shadows, instancing and timing. */
export interface TestScene {
  step(stepSeconds: number): void;
  interpolate(alpha: number): void;
}

const TREE_COUNT = 140;
const ROCK_COUNT = 50;
const WORLD_RADIUS = 55;
const CLEARING_RADIUS = 17;

function groundHeight(x: number, z: number): number {
  const rolling = Math.sin(x * 0.16) * Math.cos(z * 0.13) * 0.9 + Math.sin((x + z) * 0.37) * 0.18;
  // Level off towards the middle so the marker has somewhere to sit.
  return rolling * MathUtils.smoothstep(Math.hypot(x, z), 2, 12);
}

export function addTestScene(scene: Scene): TestScene {
  const random = seededRandom(7);
  addGround(scene);
  addTrees(scene, random);
  addRocks(scene, random);
  return addPendulum(scene);
}

function addGround(scene: Scene): void {
  const geometry = new PlaneGeometry(160, 160, 120, 120);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    position.setY(i, groundHeight(position.getX(i), position.getZ(i)));
  }
  geometry.computeVertexNormals();
  const ground = new Mesh(geometry, new MeshStandardMaterial({ color: 0x4c4a31, roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);
}

function addTrees(scene: Scene, random: () => number): void {
  const trunkGeometry = new CylinderGeometry(0.16, 0.34, 5, 10);
  trunkGeometry.translate(0, 2.4, 0);
  const crownGeometry = new ConeGeometry(1.7, 5.5, 12, 4);
  crownGeometry.translate(0, 6.2, 0);

  const trunks = instanced(
    trunkGeometry,
    new MeshStandardMaterial({ color: 0x4d3d2f, roughness: 0.95 }),
    TREE_COUNT,
  );
  const crowns = instanced(
    crownGeometry,
    new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
    TREE_COUNT,
  );

  const placer = new Object3D();
  const tint = new Color();
  for (let i = 0; i < TREE_COUNT; i++) {
    placeOnGround(placer, random, CLEARING_RADIUS);
    placer.scale.setScalar(0.75 + random() * 0.7);
    placer.rotation.set((random() - 0.5) * 0.08, random() * Math.PI * 2, (random() - 0.5) * 0.08);
    placer.updateMatrix();
    trunks.setMatrixAt(i, placer.matrix);
    crowns.setMatrixAt(i, placer.matrix);
    crowns.setColorAt(i, tint.setHSL(0.25 + random() * 0.07, 0.24, 0.17 + random() * 0.07));
  }
  scene.add(trunks, crowns);
}

function addRocks(scene: Scene, random: () => number): void {
  const rocks = instanced(
    new IcosahedronGeometry(0.5, 1),
    new MeshStandardMaterial({ color: 0x6c6e67, roughness: 0.9, flatShading: true }),
    ROCK_COUNT,
  );
  const placer = new Object3D();
  for (let i = 0; i < ROCK_COUNT; i++) {
    placeOnGround(placer, random, 3);
    placer.rotation.set(random() * 3, random() * 3, random() * 3);
    placer.scale.set(0.6 + random(), 0.4 + random() * 0.6, 0.6 + random());
    placer.updateMatrix();
    rocks.setMatrixAt(i, placer.matrix);
  }
  scene.add(rocks);
}

/** A swinging weight driven by the fixed step. Judder here means the loop is wrong. */
function addPendulum(scene: Scene): TestScene {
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
  const rope = new Mesh(
    new CylinderGeometry(0.025, 0.025, 2.6, 6),
    new MeshStandardMaterial({ color: 0x8b7a58, roughness: 1 }),
  );
  rope.position.y = -1.3;
  const weight = new Mesh(
    new IcosahedronGeometry(0.42, 4),
    new MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.45 }),
  );
  weight.position.y = -2.7;
  swing.add(rope, weight);

  for (const mesh of [beam, ...posts, rope, weight]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  // Off to one side, clear of the creature.
  const frame = new Object3D();
  frame.position.set(-3.5, 0, -4);
  frame.add(beam, ...posts, swing);
  scene.add(frame);

  let angle = 0.7;
  let previousAngle = angle;
  let velocity = 0;
  return {
    step(stepSeconds) {
      previousAngle = angle;
      velocity -= (9.81 / 2.7) * Math.sin(angle) * stepSeconds;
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

/** Picks an even spread of points outside the clearing. */
function placeOnGround(object: Object3D, random: () => number, innerRadius: number): void {
  const radius = Math.sqrt(MathUtils.lerp(innerRadius ** 2, WORLD_RADIUS ** 2, random()));
  const angle = random() * Math.PI * 2;
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  object.position.set(x, groundHeight(x, z), z);
}

/** Mulberry32: the same layout every load, so measurements are comparable. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
