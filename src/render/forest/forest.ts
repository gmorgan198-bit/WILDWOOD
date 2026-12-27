import {
  Color, DoubleSide, Euler, Frustum, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshStandardMaterial, type Object3D,
  type PerspectiveCamera, type Scene, Vector3,
} from 'three';
import { forestConfig as config, type Quality, qualityLevels } from '../../data/forest';
import { CLIMBED, GREAT_TREES } from '../../world/canopy';
import { patches, toCrag, undergrowth } from '../../world/forest';
import { createLimbGeometry } from '../../world/geometry';
import { GIANT_HEIGHT, giantRadius } from '../../world/giant';
import { groundHeight, nearCrag, seededRandom, type WorldLayout } from '../../world/layout';
import type { Limb } from '../../world/limb';
import { nearRiver } from '../../world/river';
import { SLIM } from '../../world/slim';
import type { DaylightUniforms } from '../daylight';
import { createShafts, createSky } from './atmosphere';
import { cragFerns, CragMesh } from './cragMesh';
import { Drift } from './drift';
import { createBarkPictures, createLeafPicture, createLitterPicture } from './pictures';
import { type Planted, Scatter } from './scatter';
import * as shapes from './shapes';
import { ShadeMap } from './shadeMap';
import { createFloorMap, createNoise, isWoodland, type Kind, plantShadow, woodland, type WoodOptions, type WoodUniforms } from './woodLight';

/** `rich` layers are only drawn on the setting with everything. */
interface Layer { scatter: Scatter; near: number; far: number; thin?: boolean; rich?: boolean }

const { lerp } = MathUtils;
const UP = new Vector3(0, 1, 0);

/** Everything that grows, and how it is lit. Reads the layout; nothing here can be collided with. */
export class Forest {
  readonly stone: MeshStandardMaterial;
  readonly wood: MeshStandardMaterial;
  readonly ground: MeshStandardMaterial;
  private readonly node = new Group();
  readonly shared: WoodUniforms;
  /** To be drawn again whenever the sun has moved. */
  readonly shade: ShadeMap;
  private readonly layers: Layer[] = [];
  private readonly shafts: Mesh;
  private readonly drift: Drift;
  private readonly crag: CragMesh;
  private readonly leaves = createLeafPicture();
  private readonly bark = createBarkPictures();
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private level = qualityLevels.medium;

  constructor(scene: Scene, private readonly layout: WorldLayout, limbs: readonly Limb[], daylight: DaylightUniforms) {
    this.shade = new ShadeMap(layout, daylight);
    this.shared = {
      ...daylight, uShade: { value: this.shade.texture }, uFloor: { value: createFloorMap(layout) }, uNoise: { value: createNoise() },
      uWind: { value: 0 }, uBody: { value: new Vector3() }, uReach: { value: 30 }, uEye: { value: new Vector3() }, uAdded: { value: 1 },
    };
    this.stone = this.teach(new MeshStandardMaterial({ color: 0x77776f, roughness: 0.92 }), { kind: 'stone', moss: 0.5 });
    this.wood = this.barkOf(0xb9a892, 0.5);
    this.ground = this.teach(new MeshStandardMaterial({ map: createLitterPicture(), roughness: 1 }), { kind: 'ground' });
    this.shafts = createShafts(this.shared);
    this.drift = new Drift(this.shared);
    this.addGiants();
    this.addSlim();
    this.addClimbing(limbs);
    this.addStill();
    this.crag = new CragMesh(this.stone);
    this.node.add(this.crag.node);
    this.addUndergrowth();
    this.addMoss();
    this.node.add(createSky(this.shared), this.shafts, this.drift.node);
    scene.add(this.node);
  }

  private teach(material: MeshStandardMaterial, options: WoodOptions): MeshStandardMaterial {
    woodland(material, this.shared, options);
    return material;
  }

  private barkOf(colour: number, moss: number): MeshStandardMaterial {
    return this.teach(new MeshStandardMaterial({ map: this.bark.colour, bumpMap: this.bark.height, bumpScale: 5, roughness: 0.95, color: colour }), { kind: 'bark', moss });
  }

  private leaf(small: boolean, thick = false): MeshStandardMaterial {
    return this.teach(new MeshStandardMaterial({
      map: this.leaves, alphaTest: 0.42, alphaToCoverage: true, side: DoubleSide, vertexColors: true, roughness: 0.75, envMapIntensity: 0,
    }), { kind: 'leaf', small, thick });
  }

  /** Sun and shade for things made elsewhere. Call once everything is in the scene. */
  shadeAll(root: Object3D, kind: Kind = 'plain'): void {
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      for (const material of [node.material].flat()) {
        if (material instanceof MeshStandardMaterial && !isWoodland(material)) this.teach(material, { kind });
      }
    });
  }

  private layer(scatter: Scatter, near: number, far: number, thin = false, rich = false): void {
    scatter.mesh.receiveShadow = true;
    this.layers.push({ scatter, near, far, thin, rich });
    this.node.add(scatter.mesh);
  }

  private addGiants(): void {
    const { giants, trees, limbs } = this.layout;
    const tint = (n: number): Color => new Color().setHSL(0.045 + n * 0.03, 0.12, 0.72 + n * 0.2);
    const trunks = giants.map(({ x, y, z, radius, tall, yaw, tint: n }): Planted => ({ matrix: place(x, y, z, yaw, radius, tall, radius), colour: tint(n) }));
    const crowns = giants.map(({ x, y, z, tall, yaw, tint: n }): Planted => ({ matrix: place(x, y, z, yaw, 1, tall, 1), colour: new Color().setHSL(0.27, 0.12, 0.6 + n * 0.25) }));
    const bark = this.barkOf(0xffffff, 0.5);
    const leaf = this.leaf(false);
    const trunk = (up: number): number => giantRadius(0.6, up);
    const add = (geometry: ReturnType<typeof shapes.fern>, material: MeshStandardMaterial, things: Planted[], near: number, far: number): void =>
      this.layer(new Scatter(geometry, material, things, 9, 34, 5), near, far);
    add(shapes.giantTrunk(56, shapes.giantHeights.near), bark, trunks, 0, 26);
    add(shapes.giantTrunk(15, shapes.giantHeights.far), bark, trunks, 26, 95);
    const small = (x: number, y: number, z: number, size: number): Planted => ({ matrix: place(x, y, z, x * 7 + z, size, size, size), colour: tint(0.5) });
    add(shapes.giantRoots(), bark, [
      ...trunks, ...trees.map(({ x, y, z, scale }) => small(x, y, z, 0.27 * scale)),
      ...limbs.flatMap(({ kind, points: [foot] }) => (kind === 'trunk' && foot ? [small(foot[0], groundHeight(foot[0], foot[2]), foot[2], foot[3] * 0.92)] : [])),
    ], 0, 20);
    add(shapes.conifer(58, 2, 9, GIANT_HEIGHT, 5.8, trunk, 6, 4), leaf, crowns, 0, 34);
    add(shapes.conifer(34, 1, 10, GIANT_HEIGHT, 6.4, trunk, 0, 4), leaf, crowns, 34, 95);
  }

  private addSlim(): void {
    const { trees } = this.layout;
    const things = trees.map(({ x, y, z, scale, yaw, tint }): Planted => ({ matrix: place(x, y, z, yaw, scale, scale, scale), colour: new Color().setHSL(0.09, 0.08, 0.5 + tint * 0.25) }));
    const crowns = things.map(({ matrix }, i): Planted => ({ matrix, colour: new Color().setHSL(0.24, 0.16, 0.72 + (trees[i]?.tint ?? 0) * 0.26) }));
    const trunk = (up: number): number => SLIM.radius * (1 - (0.8 * up) / SLIM.height);
    const bark = this.barkOf(0xffffff, 0.42);
    const leaf = this.leaf(false);
    this.layer(new Scatter(shapes.slimTrunk(12), bark, things, 9, 20, 2), 0, 80);
    this.layer(new Scatter(shapes.conifer(34, 2, 3.6, SLIM.height, 2.1, trunk, 4, 8), leaf, crowns, 9, 20, 3), 0, 26);
    this.layer(new Scatter(shapes.conifer(18, 1, 3.6, SLIM.height, 2.5, trunk, 0, 8), leaf, crowns, 9, 20, 3), 26, 80);
  }

  /** The climbing trees. Leaves grow past where the creature climbs, so they never hide it. */
  private addClimbing(limbs: readonly Limb[]): void {
    // One mesh for each tree, so only trees in view, or near enough to cast a shadow, are drawn.
    const material = this.barkOf(0xc9b8a4, 0.4);
    const trees = new Map<string, Limb[]>();
    for (const limb of limbs) {
      const name = limb.data.name.split(' ')[0] as string;
      trees.set(name, [...(trees.get(name) ?? []), limb]);
    }
    const barks = [...trees.values()].map((parts) => new Mesh(createLimbGeometry(parts), material));
    const random = seededRandom(11);
    const at = { centre: new Vector3(), axis: new Vector3(), radius: 0 };
    const [sprays, curtains]: [Matrix4[], Matrix4[]] = [[], []];
    const { vines } = this.layout;
    const great = new Set(GREAT_TREES.map(({ name }) => name));
    for (const limb of limbs) {
      const trunk = limb.data.kind === 'trunk';
      if (great.has(limb.data.name)) continue; // These have crowns of their own.
      // Leafy side twigs along the high branches, low on their flanks so the way along stays clear.
      if (!trunk && great.has(limb.data.name.split(' ')[0] as string)) {
        for (let along = limb.length * 0.35; along < limb.length * 0.8; along += 0.32) {
          limb.at(along, at);
          const side = random() < 0.5 ? 1 : -1;
          const size = lerp(0.8, 1.3, random());
          sprays.push(place(at.centre.x + at.axis.z * side * (at.radius + 0.22), at.centre.y - at.radius - lerp(0.12, 0.4, random()), at.centre.z - at.axis.x * side * (at.radius + 0.22), random() * 7, size, size, size));
        }
      }
      const from = limb.length * (trunk ? 0.86 : 0.8);
      const count = Math.round((limb.length - from) * (trunk ? 34 : 24)) + 10;
      for (let i = 0; i < count; i++) {
        limb.at(lerp(from, limb.length, random()), at);
        const spread = trunk ? 1.3 : 0.5;
        const size = (trunk ? 1.5 : 1) * lerp(0.8, 1.4, random());
        sprays.push(place(at.centre.x + (random() - 0.5) * spread, at.centre.y + (random() - 0.35) * spread * 0.7, at.centre.z + (random() - 0.5) * spread, random() * 7, size, size, size));
      }
      if (trunk || vines.some((vine) => vine.limb === limb.data.name) || limb.data.name === 'Lookout branch 1') continue;
      // Clear of where paws and vines go: only out near the leaves.
      limb.at(limb.length * 0.93, at);
      curtains.push(place(at.centre.x, at.centre.y - at.radius, at.centre.z, Math.atan2(at.axis.x, at.axis.z) + Math.PI / 2, 0.7, lerp(0.4, 0.75, random()), 0.7));
    }
    const leaf = this.leaf(false);
    const all = [still(shapes.leafSpray(), leaf, sprays), still(shapes.mossCurtain(), leaf, curtains)];
    const [tint, spray] = [new Color(), all[0] as InstancedMesh];
    for (let i = 0; i < sprays.length; i++) spray.setColorAt(i, tint.setHSL(lerp(0.2, 0.27, random()), 0.16, lerp(0.75, 0.98, random())));
    (all[1] as InstancedMesh).setColorAt(0, tint.set(0xffffff));
    for (const mesh of [...barks, ...all]) mesh.castShadow = mesh.receiveShadow = true;
    this.node.add(...barks, ...all);
    // Crowns begin above the highest place a great tree can be climbed to.
    const crowns = GREAT_TREES.map(({ x, z, height }): Planted => ({ matrix: place(x, groundHeight(x, z), z, x, 1, height / 27, 1), colour: new Color().setHSL(0.25, 0.14, 0.82) }));
    const inside = (up: number): number => lerp(0.7, 0.12, up / 27);
    this.layer(new Scatter(shapes.conifer(64, 2, 27 * CLIMBED + 1.2, 27.5, 6.4, inside, 0, 14), leaf, crowns, 9, 30, 6), 0, 95);
  }

  /** Rocks, fallen trunks and the course. */
  private addStill(): void {
    const { rocks, logs } = this.layout;
    const stones = still(shapes.wornRock(5), this.stone, rocks.map(({ x, y, z, size, turn: [a, b, c] }) => {
      const matrix = new Matrix4().makeRotationFromEuler(new Euler(a, b, c));
      return matrix.scale(new Vector3(...size)).setPosition(x, y, z);
    }));
    const fallen = new Mesh(shapes.fallenLogs(logs), this.barkOf(0xb9a892, 0.62));
    for (const mesh of [stones, fallen]) mesh.castShadow = mesh.receiveShadow = true;
    this.node.add(stones, fallen);
  }

  private addUndergrowth(): void {
    const random = seededRandom(41);
    const { giants, trees, rocks, logs, limbs } = this.layout;
    const taken = [
      ...giants.map(({ x, z, radius }) => ({ x, z, r: radius * 1.75 })), ...trees.map(({ x, z }) => ({ x, z, r: 0.45 })),
      ...rocks.map(({ x, z, size }) => ({ x, z, r: Math.max(size[0], size[2]) * 0.5 })),
      ...limbs.flatMap(({ kind, points: [foot] }) => (kind === 'trunk' && foot ? [{ x: foot[0], z: foot[2], r: foot[3] * 1.15 }] : [])),
      ...logs.flatMap(({ position: [x, , z], length, radius, yaw }) => [-0.4, -0.2, 0, 0.2, 0.4].map((k) => ({ x: x + Math.cos(yaw) * length * k, z: z - Math.sin(yaw) * length * k, r: radius + 0.25 }))),
    ];
    /** Tries places, more likely where growth is thick, and in drifts of the same plant. */
    const sow = (count: number, thickest: number, salt: number, size: [number, number], light: [number, number], least = 0.45): Planted[] => {
      const found: Planted[] = [];
      for (let tries = 0; tries < count * 12 && found.length < count; tries++) {
        // Many crowd round the feet of the great trees.
        const host = random() < 0.4 ? giants[Math.floor(random() * giants.length)] : undefined;
        const [far, angle] = [host ? host.radius * 1.7 + random() * 2.6 : Math.sqrt(random()) * 61, random() * Math.PI * 2];
        const [x, z] = [(host?.x ?? 0) + Math.cos(angle) * far, (host?.z ?? 0) + Math.sin(angle) * far];
        if (Math.hypot(x, z) > 72) continue;
        const growth = undergrowth(x, z, false);
        const drift = MathUtils.smoothstep(patches(x + salt, z - salt * 0.7), -0.7, 0.5);
        if (growth < least || random() > Math.max(growth, least * 3) * lerp(0.3, 1, drift) * thickest || nearRiver(x, z, 0.5)) continue;
        if (taken.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.r)) continue;
        const scale = lerp(...size, random()) * lerp(0.7, 1, growth);
        const y = groundHeight(x, z) - 0.03;
        const tilt = new Vector3(groundHeight(x - 0.3, z) - groundHeight(x + 0.3, z), 0.6, groundHeight(x, z - 0.3) - groundHeight(x, z + 0.3)).normalize().lerp(UP, 0.4).normalize();
        found.push({ matrix: place(x, y, z, random() * 7, scale, scale * lerp(0.85, 1.15, random()), scale, tilt), colour: new Color().setHSL(lerp(0.18, 0.27, random()), 0.2, lerp(...light, random())) });
      }
      // The crag and the way to it came last. Clearing them afterwards leaves everything else where it was.
      return found.filter(({ matrix: { elements } }) => {
        const [x, z] = [elements[12] as number, elements[14] as number];
        return !nearCrag(x, z, -2.2) && toCrag(x, z) > config.trailWidth * lerp(0.9, 1.8, patches(x * 3, z * 3) * 0.5 + 0.5);
      });
    };
    const leaf = this.leaf(true);
    const { plants } = config;
    const ferns = sow(plants.ferns, 1, 0, [0.42, 1.05], [0.62, 0.95]);
    this.layer(new Scatter(shapes.fern(13, 4), leaf, ferns, 5, 0.6, 1), 0, 13, true);
    this.layer(new Scatter(shapes.fern(6, 2), leaf, ferns, 5, 0.6, 1), 13, Infinity, true);
    this.layer(new Scatter(shapes.shrub(), leaf, sow(plants.shrubs, 0.7, 17, [0.45, 0.95], [0.6, 0.85]), 5, 1, 1), 0, Infinity, true);
    this.layer(new Scatter(shapes.sorrel(), leaf, sow(plants.sorrel, 1, 31, [0.7, 1.4], [0.65, 0.95]), 5, 0.1, 0.6), 0, Infinity, true);
    const ledges = cragFerns();
    this.layer(new Scatter(shapes.fern(13, 4), leaf, ledges, 5, 0.6, 7), 0, 16, true);
    this.layer(new Scatter(shapes.fern(6, 2), leaf, ledges, 5, 0.6, 7), 16, Infinity, true);
    // Everything below is only for the setting with everything.
    const more = sow(plants.moreFerns, 1, 5, [0.55, 1.45], [0.62, 0.95]);
    this.layer(new Scatter(shapes.fern(15, 5), leaf, more, 5, 0.9, 1.3), 0, 8, true, true);
    this.layer(new Scatter(shapes.fern(8, 3), leaf, more, 5, 0.9, 1.3), 8, Infinity, true, true);
    const lawn = sow(plants.grass, 1.6, 53, [0.6, 1.5], [0.7, 1], 0.12);
    this.layer(new Scatter(shapes.grass(26), leaf, lawn, 4, 0.3, 0.5), 0, 7, true, true);
    this.layer(new Scatter(shapes.grass(9), leaf, lawn, 4, 0.3, 0.5), 7, 15, true, true);
    const shadow = plantShadow(leaf, this.shared);
    for (const { scatter, thin, near } of this.layers) if (thin && near === 0) scatter.mesh.customDepthMaterial = shadow;
  }

  /** Shaggy moss on the shaded and leaning sides of the great trunks, thickest at the foot. */
  private addMoss(): void {
    const random = seededRandom(77);
    const [out, up, side] = [new Vector3(), new Vector3(), new Vector3()];
    const tufts: Planted[] = [];
    const tint = (): Color => new Color().setHSL(lerp(0.19, 0.24, random()), 0.5, lerp(0.8, 1, random()));
    const add = (x: number, y: number, z: number, size: number): void => {
      side.crossVectors(UP, out).normalize();
      up.crossVectors(out, side).normalize();
      tufts.push({ matrix: new Matrix4().makeBasis(side, up, out).scale(new Vector3(size, size, size)).setPosition(x, y, z), colour: tint() });
    };
    for (const { x, y, z, radius, tall, yaw } of this.layout.giants) {
      for (let i = 0; i < 900; i++) {
        const [angle, high] = [random() * Math.PI * 2, 6.5 * random() ** 2.1];
        const world = angle + yaw;
        // The same side as the flat moss drawn on the bark, and the ridges more than the folds.
        const facing = (Math.sin(world) * -0.55 + Math.cos(world) * 0.83) * 0.5 + 0.5;
        const ridge = giantRadius(angle, high) / giantRadius(angle + 0.3, high) + giantRadius(angle, high) / giantRadius(angle - 0.3, high) - 2;
        if (random() > facing * 0.65 + Math.exp(-high / 1.5) * 0.4 + ridge * 0.9 - 0.12) continue;
        const wide = giantRadius(angle, high) * radius;
        const slope = ((giantRadius(angle, Math.max(high - 0.1, 0)) - giantRadius(angle, high + 0.1)) * radius) / (0.2 * tall);
        const turn = (giantRadius(angle + 0.03, high) - giantRadius(angle - 0.03, high)) / 0.06 / giantRadius(angle, high);
        out.set(Math.sin(world) - Math.cos(world) * turn, slope * 0.7, Math.cos(world) + Math.sin(world) * turn).normalize();
        add(x + Math.sin(world) * wide, y + high * tall, z + Math.cos(world) * wide, lerp(0.26, 0.5, random()) * lerp(1, 1.35, radius / 1.75));
      }
    }
    const leaf = this.leaf(true, true);
    this.layer(new Scatter(shapes.mossTuft(), leaf, tufts, 5, 2, 0.5), 0, 13, true, true);
  }

  setQuality(quality: Quality): void {
    this.level = qualityLevels[quality];
    this.shared.uReach.value = this.level.plantReach;
    this.shafts.visible = this.level.shafts;
    this.shared.uAdded.value = this.level.finish ? 2.2 : 1;
    this.drift.setShare(this.level.drift);
    // Ferns and shrubs cast shadows of their own when there is a picture sharp enough to show them.
    for (const { scatter, near, thin } of this.layers) if (scatter.mesh.customDepthMaterial) scatter.mesh.castShadow = this.level.finish && near === 0 && thin === true;
  }

  /** @param height of the picture in pixels. */
  resize(height: number): void {
    this.drift.resize(height);
  }

  /** Shows all the trees round a place, for a picture taken in every direction. */
  surround(eye: Vector3): void {
    this.shafts.visible = this.drift.node.visible = false;
    this.crag.update(eye, 0);
    for (const { scatter, far, thin } of this.layers) scatter.update(eye, null, 0, thin ? 0 : far > 60 ? 60 : 0);
  }

  update(camera: PerspectiveCamera, body: Vector3, seconds: number, under: boolean): void {
    this.shared.uWind.value += seconds;
    this.shared.uBody.value.copy(body);
    this.shared.uEye.value.copy(camera.position);
    this.shafts.visible = this.level.shafts && !under;
    this.drift.node.visible = !under;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { plants, plantReach, detail } = this.level;
    this.crag.update(camera.position, this.level.crag);
    for (const { scatter, near, far, thin, rich } of this.layers) {
      if (rich && !this.level.finish) {
        scatter.mesh.visible = false;
        continue;
      }
      const limit = thin ? Math.min(far * detail, plantReach + 4) : far > 60 ? far : far * detail;
      scatter.update(camera.position, this.frustum, near * detail, limit, thin ? plants : 1);
    }
  }
}

function place(x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, up = UP): Matrix4 {
  const matrix = new Matrix4().makeRotationY(yaw);
  if (up !== UP) {
    const side = new Vector3(1, 0, 0).cross(up).normalize();
    matrix.premultiply(new Matrix4().makeBasis(new Vector3().crossVectors(up, side), up, side));
  }
  return matrix.scale(new Vector3(sx, sy, sz)).setPosition(x, y, z);
}

function still(geometry: ReturnType<typeof shapes.fern>, material: MeshStandardMaterial, places: readonly Matrix4[]): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, places.length);
  places.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
  return mesh;
}
