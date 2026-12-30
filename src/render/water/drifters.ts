import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, MathUtils, MeshStandardMaterial, Object3D, Vector3,
} from 'three';
import { lakeAt } from '../../world/lake';
import { LOWER, RIVER } from '../../data/river';
import { waterLook } from '../../data/water';
import type { CharacterView } from '../../character/character';
import type { River } from '../../world/river';

interface Drifter { at: Vector3; velocity: Vector3; turn: number; spin: number; size: number; left: number; whole: number; down: number }

const random = (from: number, to: number): number => from + Math.random() * (to - from);

function leafGeometry(): BufferGeometry {
  // A curled blade: eight triangles.
  const outline: [number, number][] = [[-0.5, 0], [-0.2, 0.2], [0.15, 0.18], [0.5, 0]];
  const points: number[] = [];
  const index: number[] = [];
  for (const [x, w] of outline) points.push(x, 0.1 * x * x, 0, x, 0.09 * w + 0.12 * x * x, w, x, 0.09 * w + 0.12 * x * x, -w);
  for (let i = 0; i < outline.length - 1; i++) {
    const a = i * 3;
    index.push(a, a + 1, a + 4, a, a + 4, a + 3, a, a + 5, a + 2, a, a + 3, a + 5);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Leaves on the water and motes in it, all carried by the current and pushed about by the creature. */
export class Drifters {
  readonly leaves = new InstancedMesh(leafGeometry(), new MeshStandardMaterial({ roughness: 0.7, side: DoubleSide }), waterLook.leaves);
  readonly motes = new InstancedMesh(leafGeometry(), new MeshStandardMaterial({ color: 0x8f9470, roughness: 1, side: DoubleSide }), waterLook.motes);
  private readonly floating: Drifter[];
  private readonly sunk: Drifter[];
  /** By a lake, where those left behind come along. */
  private lost = false;
  private readonly placer = new Object3D();
  private readonly away = new Vector3();

  constructor(private readonly river: River) {
    const make = (): Drifter => ({ at: new Vector3(), velocity: new Vector3(), turn: random(0, 7), spin: random(-0.4, 0.4), size: 1, left: 0, whole: 1, down: 0 });
    this.floating = Array.from({ length: waterLook.leaves }, make);
    this.sunk = Array.from({ length: waterLook.motes }, make);
    const tint = new Color();
    this.floating.forEach((leaf, i) => {
      this.relaunch(leaf);
      leaf.left = random(3, leaf.whole);
      leaf.size = random(0.05, 0.1);
      this.leaves.setColorAt(i, tint.setHSL(random(0.06, 0.17), random(0.3, 0.5), random(0.16, 0.3)));
    });
    this.leaves.frustumCulled = this.motes.frustumCulled = false;
  }

  private relaunch(leaf: Drifter, near?: Vector3): void {
    leaf.velocity.set(0, 0, 0);
    leaf.left = leaf.whole = random(25, 60);
    // By a lake they lie on the water round the creature. The river has its own places for them.
    if (near && lakeAt(near.x, near.z)) {
      const [turn, far] = [random(0, Math.PI * 2), random(2, 16)];
      const [x, z] = [near.x + Math.sin(turn) * far, near.z + Math.cos(turn) * far];
      const at = lakeAt(x, z, 0);
      leaf.at.set(x, at?.lake.level ?? LOWER, z);
      if (!at) leaf.left = 0;
      return;
    }
    const from = RIVER[Math.floor(Math.random() * RIVER.length)] as (typeof RIVER)[number];
    const [turn, far] = [random(0, Math.PI * 2), Math.sqrt(Math.random()) * from.half * 0.85];
    leaf.at.set(from.x + Math.sin(turn) * far, LOWER, from.z + Math.cos(turn) * far);
  }

  update(view: CharacterView, seconds: number, eye: Vector3, under: boolean): void {
    this.lost = lakeAt(view.root.x, view.root.z) !== null;
    this.floating.forEach((leaf, i) => {
      leaf.left -= seconds;
      const water = this.river.read(leaf.at.x, leaf.at.y, leaf.at.z);
      if (!water || leaf.left <= 0 || (this.lost && leaf.at.distanceTo(view.root) > 26)) this.relaunch(leaf, view.root);
      else this.carry(leaf, water.flowX, 0, water.flowZ, view, seconds, 1.1);
      if (water) leaf.at.y = water.surface + 0.006;
      this.place(this.leaves, i, leaf, 0);
    });
    this.leaves.instanceMatrix.needsUpdate = true;
    this.motes.visible = under;
    if (!under) return;
    this.sunk.forEach((mote, i) => {
      mote.left -= seconds;
      const far = mote.at.distanceTo(eye);
      if (mote.left <= 0 || far > 4.5) {
        mote.at.set(eye.x + random(-3.2, 3.2), eye.y + random(-1.8, 1.2), eye.z + random(-3.2, 3.2));
        mote.velocity.set(0, 0, 0);
        mote.size = random(0.006, 0.016);
        mote.left = mote.whole = random(4, 9);
      }
      const water = this.river.read(mote.at.x, mote.at.y, mote.at.z);
      if (!water || mote.at.y > water.surface - 0.05) mote.left = 0;
      else this.carry(mote, water.flowX, -0.02, water.flowZ, view, seconds, 0.8);
      this.place(this.motes, i, mote, i);
    });
    this.motes.instanceMatrix.needsUpdate = true;
  }

  /** Goes with the water, and with whatever the creature stirs up as it passes. */
  private carry(it: Drifter, x: number, y: number, z: number, view: CharacterView, seconds: number, reach: number): void {
    const { away } = this;
    away.copy(it.at).sub(view.root);
    away.y -= 0.26;
    const far = away.length();
    if (view.swim.wading > 0 && far < reach) {
      const stir = (1 - far / reach) ** 2 * Math.min(view.speed + Math.abs(view.verticalSpeed) + 0.2, 4);
      away.multiplyScalar(stir / Math.max(far, 0.1));
      x += away.x * 1.4 + Math.sin(view.yaw) * stir * 0.5;
      y += away.y;
      z += away.z * 1.4 + Math.cos(view.yaw) * stir * 0.5;
      it.spin = MathUtils.clamp(it.spin + (away.x - away.z) * seconds * 6, -5, 5);
    }
    const follow = 1 - Math.exp(-3 * seconds);
    it.velocity.x += (x - it.velocity.x) * follow;
    it.velocity.y += (y - it.velocity.y) * follow;
    it.velocity.z += (z - it.velocity.z) * follow;
    it.at.addScaledVector(it.velocity, seconds);
    it.spin *= Math.exp(-0.5 * seconds);
    it.turn += (it.spin + 0.1) * seconds;
  }

  private place(mesh: InstancedMesh, i: number, it: Drifter, tumble: number): void {
    const { placer } = this;
    // Grows in and shrinks away, so none pops.
    const shown = Math.min(MathUtils.smoothstep(it.left, 0, 1.5), MathUtils.smoothstep(it.whole - it.left, 0, 1.5));
    placer.position.copy(it.at);
    placer.rotation.set(tumble && it.turn * 0.7 + tumble, it.turn, tumble && it.turn * 0.5);
    placer.scale.setScalar(Math.max(it.size * shown, 0.0001));
    placer.updateMatrix();
    mesh.setMatrixAt(i, placer.matrix);
  }
}
