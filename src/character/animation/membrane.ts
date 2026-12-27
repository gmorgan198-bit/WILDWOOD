import {
  BackSide, type Bone, BufferAttribute, BufferGeometry, Color, DataTexture, FrontSide, LinearFilter,
  LinearMipmapLinearFilter, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Object3D, SRGBColorSpace, Vector3,
} from 'three';
import { creatureConfig } from '../../data/creature';
import type { CharacterView } from '../character';
import type { CreatureRig } from './creatureRig';

const config = creatureConfig.membrane;
/** Main sheet: points out from the flank, and from wrist to ankle. */
const COLUMNS = 11;
const ROWS = 25;
/** Front web: points along the arm, and from arm to neck. */
const WEB_COLUMNS = 9;
const WEB_ROWS = 4;
const POINTS_PER_SIDE = COLUMNS * ROWS + WEB_COLUMNS * WEB_ROWS;
const RIBS = 5;

interface Side {
  sign: number;
  shoulder: Bone;
  elbow: Bone;
  wrist: Bone;
  hip: Bone;
  knee: Bone;
  ankle: Bone;
}

/**
 * Living skin stretched between the limbs. Rebuilt from the skeleton each frame,
 * so it is always attached, folds as limbs close, and can catch the air.
 */
export class Membrane {
  readonly node = new Object3D();
  private readonly geometry = new BufferGeometry();
  private readonly positions: Float32Array;
  private readonly attribute: BufferAttribute;
  private readonly sides: Side[];
  private readonly spineBones: Bone[];
  private readonly neck: Bone;
  private readonly toBody = new Matrix4();
  private spread = 0;
  private clock = 0;
  private gliding = 0;
  private load = 0;

  constructor(rig: CreatureRig) {
    this.positions = new Float32Array(POINTS_PER_SIDE * 2 * 3);
    this.attribute = new BufferAttribute(this.positions, 3);
    this.geometry.setAttribute('position', this.attribute);
    this.geometry.setAttribute('uv', createUv());
    this.geometry.setIndex(createIndex());

    this.sides = [1, -1].map((sign) => {
      const n = sign > 0 ? 'L' : 'R';
      return {
        sign, shoulder: rig.bone(`upperArm${n}`), elbow: rig.bone(`foreArm${n}`), wrist: rig.bone(`hand${n}`),
        hip: rig.bone(`thigh${n}`), knee: rig.bone(`shin${n}`), ankle: rig.bone(`foot${n}`),
      };
    });
    this.spineBones = [rig.bone('spine2'), rig.bone('spine1')];
    this.neck = rig.bone('neck');

    for (const under of [false, true]) {
      const material = new MeshStandardMaterial({
        map: createSkinTexture(under), roughness: under ? 0.6 : 0.85, side: under ? BackSide : FrontSide,
      });
      if (under) glowFromBelow(material);
      const mesh = new Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.castShadow = !under;
      mesh.receiveShadow = true;
      this.node.add(mesh);
    }
  }

  /** @param body the node this membrane shares a space with, matrices up to date. */
  update(body: Object3D, view: CharacterView, seconds: number): void {
    const { ground, rise, fall, swing } = config.spread;
    const { glide } = view;
    const wanted = glide.active ? Math.max(glide.open, this.spread) : view.swing.vine ? swing : view.swim.active || view.grounded || view.climb.phase !== 'off' || view.state === 'crouch' ? ground : view.verticalSpeed > 0 ? rise : fall;
    this.spread = MathUtils.damp(this.spread, wanted, wanted > this.spread ? config.rate.open : config.rate.fold, seconds);
    this.clock += seconds;
    this.toBody.copy(body.matrixWorld).invert();

    const wind = Math.hypot(view.speed, view.verticalSpeed);
    const lift = MathUtils.clamp(-view.verticalSpeed / 6, -0.5, 1);
    this.gliding = MathUtils.damp(this.gliding, glide.active ? 1 : 0, 14, seconds);
    this.load = MathUtils.damp(this.load, glide.load, 12, seconds);
    this.sides.forEach((side, i) => {
      this.shapeMain(side, i * POINTS_PER_SIDE, wind, lift, view);
      this.shapeWeb(side, i * POINTS_PER_SIDE + COLUMNS * ROWS);
    });
    this.attribute.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  // Scratch points, reused every frame.
  private readonly flank = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  private readonly arm = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  private readonly leg = [new Vector3(), new Vector3(), new Vector3()];
  private readonly inner = new Vector3();
  private readonly outer = new Vector3();
  private readonly front = new Vector3();
  private readonly back = new Vector3();
  private readonly frontTip = new Vector3();
  private readonly backTip = new Vector3();
  private readonly point = new Vector3();
  private readonly along = new Vector3();

  private place(out: Vector3, bone: Bone, x = 0, y = 0, z = 0): Vector3 {
    return out.set(x, y, z).applyMatrix4(bone.matrixWorld).applyMatrix4(this.toBody);
  }

  /** A patch bounded by flank, arm, free edge and leg. */
  private shapeMain(side: Side, start: number, wind: number, lift: number, { yawRate, glide }: CharacterView): void {
    const { sign } = side;
    const [f0, f1, f2, f3] = this.flank as [Vector3, Vector3, Vector3, Vector3];
    this.place(f0, side.shoulder, 0, 0, -0.01);
    this.place(f1, this.spineBones[0] as Bone, sign * 0.044, -0.004, 0);
    this.place(f2, this.spineBones[1] as Bone, sign * 0.038, -0.004, 0);
    this.place(f3, side.hip);

    const [a0, a1, a2, a3] = this.arm as [Vector3, Vector3, Vector3, Vector3];
    this.place(a0, side.shoulder, 0, 0, -0.01);
    this.place(a1, side.elbow, 0, 0.01, -0.012);
    this.place(a2, side.wrist);
    // A spur of cartilage behind the wrist carries the corner.
    this.place(a3, side.wrist, sign * 0.03, 0.01, -0.05);
    const [l0, l1, l2] = this.leg as [Vector3, Vector3, Vector3];
    this.place(l0, side.hip);
    this.place(l1, side.knee, sign * 0.004, 0.012, 0.004);
    this.place(l2, side.ankle);

    // Folded, the corners sit at elbow and knee. Spread, at wrist and ankle.
    const { spread } = this;
    const reach = MathUtils.smoothstep(spread, 0, 0.35);
    const armEnd = MathUtils.lerp(1, 3, reach);
    const legEnd = MathUtils.lerp(1, 2, reach);
    alongPath(this.frontTip, this.arm, armEnd);
    alongPath(this.backTip, this.leg, legEnd);
    // Slack skin flaps: in a dive, and near a stall.
    const slack = this.gliding * Math.max(glide.dive, glide.landing * 0.7);
    const flutter = Math.min(wind / 9, 1) * 0.007 * (0.25 + spread) * (1 + slack);
    // The wing on the outside of a turn fills more than the inside one.
    const falling = spread * (0.03 + 0.05 * lift) * (1 - sign * MathUtils.clamp(yawRate * 0.12, -0.4, 0.4));
    const { still, perLoad, braking } = config.hollow;
    const flying = spread * (still + perLoad * MathUtils.clamp(this.load, 0, 2.4) + braking * glide.landing) * (1 + sign * MathUtils.clamp(glide.bank * 0.45, -0.4, 0.4));
    const billow = MathUtils.lerp(falling, flying, this.gliding);

    for (let row = 0; row < ROWS; row++) {
      const v = row / (ROWS - 1);
      const arch = Math.sin(Math.PI * v);
      alongPath(this.inner, this.flank, v * 3);
      this.outer.lerpVectors(this.frontTip, this.backTip, v);
      // Free edge: pulled in by tension, scalloped between the ribs.
      const pull = arch * MathUtils.lerp(0.012, 0.05, spread) + Math.abs(Math.sin(Math.PI * v * RIBS)) * 0.010 * spread;
      this.outer.x -= sign * pull;
      this.outer.y += arch * 0.03 * (1 - spread);
      for (let column = 0; column < COLUMNS; column++) {
        const u = column / (COLUMNS - 1);
        alongPath(this.front, this.arm, u * armEnd);
        alongPath(this.back, this.leg, u * legEnd);
        // Coons patch: blend the four edges, minus the doubled corners.
        const { point } = this;
        point.lerpVectors(this.inner, this.outer, u);
        point.addScaledVector(this.front, 1 - v).addScaledVector(this.back, v);
        point.addScaledVector(this.along.lerpVectors(this.arm[0] as Vector3, this.frontTip, u), -(1 - v));
        point.addScaledVector(this.along.lerpVectors(this.leg[0] as Vector3, this.backTip, u), -v);

        const belly = Math.sin(Math.PI * u);
        const edge = Math.sqrt(arch);
        point.y += belly * arch * billow;
        point.y += Math.sin(this.clock * 34 - v * 9 + u * 4) * flutter * u * arch;
        // Folded skin lies in soft pleats just outside the fur.
        const pleat = belly * 0.017 + 0.006 * Math.sin(u * Math.PI * 5);
        point.x += sign * pleat * edge * (1 - spread);
        this.write(start + row * COLUMNS + column, point);
      }
    }
  }

  /** The small steering web in front of the arm. It hides against the arm when folded. */
  private shapeWeb(side: Side, start: number): void {
    const open = MathUtils.smoothstep(this.spread, 0.1, 0.6);
    this.place(this.inner, this.neck, side.sign * 0.034, -0.008, 0);
    for (let column = 0; column < WEB_COLUMNS; column++) {
      const t = column / (WEB_COLUMNS - 1);
      alongPath(this.front, this.arm, t * 2);
      this.outer.lerpVectors(this.inner, this.arm[2] as Vector3, t);
      this.outer.z -= Math.sin(Math.PI * t) * 0.02;
      for (let row = 0; row < WEB_ROWS; row++) {
        this.point.lerpVectors(this.front, this.outer, (row / (WEB_ROWS - 1)) * open);
        this.write(start + column * WEB_ROWS + row, this.point);
      }
    }
  }

  private write(index: number, point: Vector3): void {
    this.positions[index * 3] = point.x;
    this.positions[index * 3 + 1] = point.y;
    this.positions[index * 3 + 2] = point.z;
  }
}

/** Point on a polyline, where whole numbers are its corners. */
function alongPath(out: Vector3, path: readonly Vector3[], at: number): Vector3 {
  const i = Math.min(Math.floor(at), path.length - 2);
  return out.lerpVectors(path[i] as Vector3, path[i + 1] as Vector3, at - i);
}

function createUv(): BufferAttribute {
  const uv = new Float32Array(POINTS_PER_SIDE * 2 * 2);
  let i = 0;
  for (let side = 0; side < 2; side++) {
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        uv[i++] = column / (COLUMNS - 1);
        uv[i++] = row / (ROWS - 1);
      }
    }
    for (let column = 0; column < WEB_COLUMNS; column++) {
      for (let row = 0; row < WEB_ROWS; row++) {
        uv[i++] = 0.1 + (0.3 * row) / WEB_ROWS;
        uv[i++] = 0.12 + (0.06 * column) / WEB_COLUMNS;
      }
    }
  }
  return new BufferAttribute(uv, 2);
}

/** Triangles wound so the front faces up on both sides when spread. */
function createIndex(): number[] {
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let side = 0; side < 2; side++) {
    const start = side * POINTS_PER_SIDE;
    for (let row = 0; row < ROWS - 1; row++) {
      for (let column = 0; column < COLUMNS - 1; column++) {
        const a = start + row * COLUMNS + column;
        quad(a, a + 1, a + COLUMNS + 1, a + COLUMNS, side === 1);
      }
    }
    const web = start + COLUMNS * ROWS;
    for (let column = 0; column < WEB_COLUMNS - 1; column++) {
      for (let row = 0; row < WEB_ROWS - 1; row++) {
        const a = web + column * WEB_ROWS + row;
        quad(a, a + 1, a + WEB_ROWS + 1, a + WEB_ROWS, side === 1);
      }
    }
  }
  return index;
}

/** Bark-coloured fur on top; russet skin with leaf veins underneath. */
function createSkinTexture(under: boolean): DataTexture {
  const width = 128;
  const height = 256;
  const data = new Uint8Array(width * height * 4);
  const colour = (hex: number): Color => new Color().setHex(hex, SRGBColorSpace).convertLinearToSRGB();
  const { bark, umber, russet, vein, amber } = config.colours;
  const [base, edge, line, glow] = [colour(under ? russet : bark), colour(umber), colour(vein), colour(amber)];
  const mixed = new Color();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const v = y / (height - 1);
      if (under) {
        const rib = Math.abs(((v * RIBS + 0.5) % 1) - 0.5);
        const main = MathUtils.clamp(1 - rib / (0.09 * (1.1 - 0.6 * u)), 0, 1);
        const twig = MathUtils.clamp(1 - Math.abs(((u * 8 + rib * 3.4) % 1) - 0.5) / 0.1, 0, 1) * 0.5;
        mixed.copy(base).lerp(line, Math.max(main, twig)).lerp(glow, 0.35 * MathUtils.smoothstep(u, 0.55, 1));
      } else {
        const hair = Math.sin(x * 1.9 + Math.sin(y * 0.31) * 3) * Math.sin(y * 0.9 + x * 0.17);
        mixed.copy(base).lerp(edge, u * u * 0.6).multiplyScalar(0.94 + 0.12 * hair);
      }
      const i = (y * width + x) * 4;
      data[i] = MathUtils.clamp(mixed.r, 0, 1) * 255;
      data[i + 1] = MathUtils.clamp(mixed.g, 0, 1) * 255;
      data[i + 2] = MathUtils.clamp(mixed.b, 0, 1) * 255;
      data[i + 3] = 255;
    }
  }
  const texture = new DataTexture(data, width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Cheap stand-in for daylight passing through thin skin. */
function glowFromBelow(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float worldUp = (vec4(normal, 0.0) * viewMatrix).y;
      totalEmissiveRadiance += diffuseColor.rgb * ${config.translucency.toFixed(3)} * (1.0 - smoothstep(-0.7, 0.1, worldUp));`,
    );
  };
}
