import {
  BufferGeometry, Color, DataTexture, Float32BufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter,
  MathUtils, Mesh, MeshStandardMaterial, DoubleSide, Object3D, RepeatWrapping, type Scene, SRGBColorSpace,
} from 'three';
import { createLimbGeometry } from './geometry';
import type { Limb } from './limb';

const SPRAYS_PER_METRE = 26;

/** Placeholder bark and leaves for the climbing trees: two draw calls, plus shadows. */
export function addGrove(scene: Scene, limbs: readonly Limb[]): void {
  const bark = new Mesh(createLimbGeometry(limbs), new MeshStandardMaterial({ map: createBarkTexture(), roughness: 0.95 }));
  bark.castShadow = true;
  bark.receiveShadow = true;
  scene.add(bark, createLeaves(limbs));
}

/** Leaves grow beyond the climbable part of each limb, so they never hide the creature. */
function createLeaves(limbs: readonly Limb[]): InstancedMesh {
  const random = MathUtils.seededRandom;
  random(11);
  const places = limbs.flatMap((limb) => {
    const from = limb.data.kind === 'trunk' ? limb.length * 0.86 : limb.length * 0.8;
    return Array.from({ length: Math.round((limb.length - from) * SPRAYS_PER_METRE) + 10 }, () => ({ limb, along: MathUtils.lerp(from, limb.length, random()) }));
  });
  const mesh = new InstancedMesh(sprayGeometry(), new MeshStandardMaterial({ roughness: 0.8, side: DoubleSide }), places.length);
  const placer = new Object3D();
  const tint = new Color();
  const at = { centre: placer.position.clone(), axis: placer.position.clone(), radius: 0 };
  places.forEach(({ limb, along }, i) => {
    limb.at(along, at);
    const spread = limb.data.kind === 'trunk' ? 0.9 : 0.4;
    placer.position.copy(at.centre);
    placer.position.x += (random() - 0.5) * spread;
    placer.position.y += (random() - 0.3) * spread * 0.7;
    placer.position.z += (random() - 0.5) * spread;
    placer.rotation.set((random() - 0.5) * 1.4, random() * Math.PI * 2, (random() - 0.5) * 1.4);
    placer.scale.setScalar(0.8 + random() * 0.7);
    placer.updateMatrix();
    mesh.setMatrixAt(i, placer.matrix);
    mesh.setColorAt(i, tint.setHSL(0.24 + random() * 0.06, 0.3, 0.2 + random() * 0.1));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Nine leaves fanned about a twig. */
function sprayGeometry(): BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4;
    const reach = 0.1 + i * 0.022;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const tip = [c * reach * 1.8, 0.02 + 0.012 * i, s * reach * 1.8] as const;
    const left = [c * reach - s * 0.05, 0.035 + 0.012 * i, s * reach + c * 0.05] as const;
    const right = [c * reach + s * 0.05, 0.035 + 0.012 * i, s * reach - c * 0.05] as const;
    const root = [c * 0.04, 0.012 * i, s * 0.04] as const;
    positions.push(...root, ...left, ...tip, ...root, ...tip, ...right);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Long broken ridges running up the limb. */
function createBarkTexture(): DataTexture {
  const width = 128;
  const height = 256;
  const data = new Uint8Array(width * height * 4);
  const dark = new Color(0x2e251c);
  const light = new Color(0x7a6650);
  const moss = new Color(0x55583a);
  const mixed = new Color();
  const turn = Math.PI * 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x / width) * turn;
      const v = (y / height) * turn;
      const drift = Math.sin(v * 2 + Math.sin(u * 2) * 1.5) * 0.5 + Math.sin(v * 5 + u) * 0.2;
      const ridge = Math.abs(Math.sin(u * 7 + drift * 2.2)) * 0.65 + Math.abs(Math.sin(u * 13 - drift * 3 + v * 3)) * 0.35;
      const crack = Math.sin(v * 9 + Math.sin(u * 5) * 3 + u * 4) * 0.5 + 0.5;
      const grain = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const shade = MathUtils.clamp(ridge * 0.85 + crack * 0.18 - 0.15 + (grain - Math.floor(grain) - 0.5) * 0.16, 0, 1);
      mixed.copy(dark).lerp(light, shade).lerp(moss, 0.35 * MathUtils.smoothstep(Math.sin(u + Math.sin(v) * 1.2), 0.2, 1));
      mixed.convertLinearToSRGB();
      data.set([mixed.r * 255, mixed.g * 255, mixed.b * 255, 255], (y * width + x) * 4);
    }
  }
  const texture = new DataTexture(data, width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
