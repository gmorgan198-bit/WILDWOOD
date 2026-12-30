import {
  Color, DoubleSide, Frustum, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshStandardMaterial, type Object3D,
  type PerspectiveCamera, type Scene, type Sphere, Vector2, Vector3,
} from 'three';
import { forestConfig as config, type Quality, qualityLevels } from '../../data/forest';
import { worldConfig } from '../../data/world';
import { CLIMBED, GREAT_TREES } from '../../world/canopy';
import { patches, toCrag, undergrowth } from '../../world/forest';
import { createLimbGeometry } from '../../world/geometry';
import { GIANT_HEIGHT, giantRadius } from '../../world/giant';
import { groundHeight, nearCrag, seededRandom, type WorldLayout } from '../../world/layout';
import type { Limb } from '../../world/limb';
import { nearWater } from '../../world/river';
import { SLIM } from '../../world/slim';
import type { Wilds } from '../../world/wild';
import type { DaylightUniforms } from '../daylight';
import { createShafts, createSky } from './atmosphere';
import { cragFerns, CragMesh } from './cragMesh';
import { Drift } from './drift';
import { createBarkPictures, createLeafPicture, createLitterPicture } from './pictures';
import { GroundMaps } from './groundMaps';
import { type PlantKind, plantKinds } from './plantKinds';
import { climberCrown, giantCrown, giantTrunk, mossOn, place, plant, rockOf, roots, slimCrown, slimTrunk, takenBy } from './planting';
import { type Planted, Scatter } from './scatter';
import * as shapes from './shapes';
import { ShadeMap } from './shadeMap';
import { type Kinds, type Shapes, WildForest } from './wildForest';
import { createNoise, isWoodland, type Kind, plantShadow, woodland, type WoodOptions, type WoodUniforms } from './woodLight';

/** `rich` layers are only drawn on the setting with everything. */
interface Layer { scatter: Scatter; near: number; far: number; thin?: boolean; rich?: boolean }

const { lerp } = MathUtils;
/** The first wood is out of sight from this far beyond its edge. */
const GONE = 105;

/** Everything that grows, and how it is lit. Reads the layout; nothing here can be collided with. */
export class Forest {
  readonly stone: MeshStandardMaterial;
  readonly wood: MeshStandardMaterial;
  readonly ground: MeshStandardMaterial;
  private readonly node = new Group();
  /** What is only in the first wood. */
  private readonly home = new Group();
  /** The land beyond it. */
  readonly wild: WildForest;
  private readonly maps: GroundMaps;
  /** The middle of the pictures of the ground. */
  private readonly middle = new Vector2();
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

  constructor(scene: Scene, private readonly layout: WorldLayout, wilds: Wilds, limbs: readonly Limb[], daylight: DaylightUniforms) {
    const uMiddle = { value: this.middle };
    this.shade = new ShadeMap(layout, daylight.uSlant, uMiddle);
    this.maps = new GroundMaps(layout, wilds, this.middle);
    this.shared = {
      ...daylight, uMiddle, uShade: { value: this.shade.texture }, uFloor: { value: this.maps.floorPicture }, uNoise: { value: createNoise() },
      uWind: { value: 0 }, uBody: { value: new Vector3() }, uReach: { value: 30 }, uEye: { value: new Vector3() }, uAdded: { value: 1 },
    };
    this.stone = this.teach(new MeshStandardMaterial({ color: 0x77776f, roughness: 0.92 }), { kind: 'stone', moss: 0.5 });
    this.wood = this.barkOf(0xb9a892, 0.5);
    this.ground = this.teach(new MeshStandardMaterial({ map: createLitterPicture(), roughness: 1 }), { kind: 'ground' });
    this.shafts = createShafts(this.shared);
    this.drift = new Drift(this.shared, this.maps.heightPicture);
    const [giants, slim] = [this.addGiants(), this.addSlim()];
    const climbers = this.addClimbing(limbs);
    this.addStill();
    this.crag = new CragMesh(this.stone);
    this.home.add(this.crag.node);
    const kinds: Kinds = { ...giants, ...slim, ...climbers, ...this.addUndergrowth(), moss: this.addMoss(), rocks: this.addRocks() };
    this.wild = new WildForest(wilds, kinds, this.shade, this.maps, this.ground, this.barkOf(0xb9a892, 0.62), this.barkOf(0xc9b8a4, 0.4));
    this.node.add(this.home, this.wild.node, createSky(this.shared), this.shafts, this.drift.node);
    scene.add(this.node);
  }

  private teach(material: MeshStandardMaterial, options: WoodOptions): MeshStandardMaterial {
    woodland(material, this.shared, options);
    return material;
  }

  /** The light of the wood, for something made elsewhere and drawn later. */
  teachPlain(material: MeshStandardMaterial): void {
    this.teach(material, { kind: 'plain' });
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

  private layer(scatter: Scatter, near: number, far: number, thin = false, rich = false): Scatter {
    scatter.mesh.receiveShadow = true;
    this.layers.push({ scatter, near, far, thin, rich });
    this.node.add(scatter.mesh);
    return scatter;
  }

  private casting(scatter: Scatter, near: number, far: number): Scatter {
    scatter.mesh.castShadow = true;
    return this.layer(scatter, near, far);
  }

  private addGiants(): Pick<Kinds, 'giantTrunks' | 'giantCrowns' | 'roots'> {
    const { giants, trees, limbs } = this.layout;
    const [trunks, crowns] = [giants.map(giantTrunk), giants.map(giantCrown)];
    const bark = this.barkOf(0xffffff, 0.5);
    const leaf = this.leaf(false);
    const trunk = (up: number): number => giantRadius(0.6, up);
    const add = (geometry: ReturnType<typeof shapes.fern>, material: MeshStandardMaterial, things: Planted[], near: number, far: number): Scatter =>
      this.layer(new Scatter(geometry, material, things, 9, 34, 5), near, far);
    return {
      giantTrunks: [add(shapes.giantTrunk(56, shapes.giantHeights.near), bark, trunks, 0, 26), add(shapes.giantTrunk(15, shapes.giantHeights.far), bark, trunks, 26, 95)],
      roots: [add(shapes.giantRoots(), bark, [
        ...trunks, ...trees.map(({ x, y, z, scale }) => roots(x, y, z, 0.27 * scale)),
        ...limbs.flatMap(({ kind, points: [foot] }) => (kind === 'trunk' && foot ? [roots(foot[0], groundHeight(foot[0], foot[2]), foot[2], foot[3] * 0.92)] : [])),
      ], 0, 20)],
      giantCrowns: [add(shapes.conifer(58, 2, 9, GIANT_HEIGHT, 5.8, trunk, 6, 4), leaf, crowns, 0, 34), add(shapes.conifer(34, 1, 10, GIANT_HEIGHT, 6.4, trunk, 0, 4), leaf, crowns, 34, 95)],
    };
  }

  private addSlim(): Pick<Kinds, 'slimTrunks' | 'slimCrowns' | 'larchCrowns'> {
    const { trees } = this.layout;
    const crowns = trees.map(slimCrown);
    const trunk = (up: number): number => SLIM.radius * (1 - (0.8 * up) / SLIM.height);
    const leaf = this.leaf(false);
    return {
      slimTrunks: [this.layer(new Scatter(shapes.slimTrunk(12), this.barkOf(0xffffff, 0.42), trees.map(slimTrunk), 9, 20, 2), 0, 80)],
      slimCrowns: [
        this.layer(new Scatter(shapes.conifer(34, 2, 3.6, SLIM.height, 2.1, trunk, 4, 8), leaf, crowns, 9, 20, 3), 0, 26),
        this.layer(new Scatter(shapes.conifer(18, 1, 3.6, SLIM.height, 2.5, trunk, 0, 8), leaf, crowns, 9, 20, 3), 26, 80),
      ],
      // Lighter and softer, and leafy lower down. None grow in the first wood.
      larchCrowns: [
        this.layer(new Scatter(shapes.conifer(44, 2, 2.9, SLIM.height, 1.8, trunk, 0, 21), leaf, [], 9, 20, 3), 0, 26),
        this.layer(new Scatter(shapes.conifer(24, 1, 2.9, SLIM.height, 2.1, trunk, 0, 21), leaf, [], 9, 20, 3), 26, 80),
      ],
    };
  }

  private addRocks(): Shapes {
    const things = this.layout.rocks.map(rockOf);
    // Spread wide, as the shadow of one just out of view may be in it.
    const rocks = [this.layer(new Scatter(shapes.wornRock(5), this.stone, things, 9, 1, 6), 0, 28), this.layer(new Scatter(shapes.wornRock(3), this.stone, things, 9, 1, 6), 28, 80)];
    for (const { mesh } of rocks) mesh.castShadow = true;
    return rocks;
  }

  /** The climbing trees. Leaves grow past where the creature climbs, so they never hide it. */
  private addClimbing(limbs: readonly Limb[]): Pick<Kinds, 'climberCrowns' | 'sprays' | 'curtains'> {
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
    this.home.add(...barks, ...all);
    const inside = (up: number): number => lerp(0.7, 0.12, up / 27);
    return {
      climberCrowns: [this.layer(new Scatter(shapes.conifer(64, 2, 27 * CLIMBED + 1.2, 27.5, 6.4, inside, 0, 14), leaf, GREAT_TREES.map(climberCrown), 9, 30, 6), 0, 95)],
      // Of the trees beyond the first wood.
      sprays: [this.casting(new Scatter(shapes.leafSpray(), leaf, [], 9, 1, 2), 0, 70)],
      curtains: [this.layer(new Scatter(shapes.mossCurtain(), leaf, [], 9, 1, 3), 0, 70)],
    };
  }

  /** Fallen trunks. */
  private addStill(): void {
    const fallen = new Mesh(shapes.fallenLogs(this.layout.logs), this.barkOf(0xb9a892, 0.62));
    fallen.castShadow = fallen.receiveShadow = true;
    this.home.add(fallen);
  }

  private addUndergrowth(): Pick<Kinds, keyof typeof plantKinds> {
    const random = seededRandom(41);
    const { giants, trees, rocks, logs, limbs } = this.layout;
    const { trees: byTrees, rocks: byRocks, logs: byLogs } = takenBy({ giants, trees, rocks, logs });
    const taken = [
      ...byTrees, ...byRocks, ...limbs.flatMap(({ kind, points: [foot] }) => (kind === 'trunk' && foot ? [{ x: foot[0], z: foot[2], r: foot[3] * 1.15 }] : [])), ...byLogs,
    ];
    /** Tries places, more likely where growth is thick, and in drifts of the same plant. */
    const sow = ({ count, thickest, least, salt, size, light }: PlantKind): Planted[] => {
      const found: Planted[] = [];
      for (let tries = 0; tries < count * 12 && found.length < count; tries++) {
        // Many crowd round the feet of the great trees.
        const host = random() < 0.4 ? giants[Math.floor(random() * giants.length)] : undefined;
        const [far, angle] = [host ? host.radius * 1.7 + random() * 2.6 : Math.sqrt(random()) * 61, random() * Math.PI * 2];
        const [x, z] = [(host?.x ?? 0) + Math.cos(angle) * far, (host?.z ?? 0) + Math.sin(angle) * far];
        if (Math.hypot(x, z) > 72) continue;
        const growth = undergrowth(x, z, false);
        const drift = MathUtils.smoothstep(patches(x + salt, z - salt * 0.7), -0.7, 0.5);
        if (growth < least || random() > Math.max(growth, least * 3) * lerp(0.3, 1, drift) * thickest || nearWater(x, z, 0.5)) continue;
        if (taken.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.r)) continue;
        found.push(plant(random, x, z, growth, size, light));
      }
      // The crag and the way to it came last. Clearing them afterwards leaves everything else where it was.
      return found.filter(({ matrix: { elements } }) => {
        const [x, z] = [elements[12] as number, elements[14] as number];
        return !nearCrag(x, z, -2.2) && toCrag(x, z) > config.trailWidth * lerp(0.9, 1.8, patches(x * 3, z * 3) * 0.5 + 0.5);
      });
    };
    const leaf = this.leaf(true);
    const ferns = sow(plantKinds.ferns);
    const made = {} as Record<keyof typeof plantKinds, Shapes>;
    made.ferns = [this.layer(new Scatter(shapes.fern(13, 4), leaf, ferns, 5, 0.6, 1), 0, 13, true), this.layer(new Scatter(shapes.fern(6, 2), leaf, ferns, 5, 0.6, 1), 13, Infinity, true)];
    made.shrubs = [this.layer(new Scatter(shapes.shrub(), leaf, sow(plantKinds.shrubs), 5, 1, 1), 0, Infinity, true)];
    made.sorrel = [this.layer(new Scatter(shapes.sorrel(), leaf, sow(plantKinds.sorrel), 5, 0.1, 0.6), 0, Infinity, true)];
    const ledges = cragFerns();
    this.layer(new Scatter(shapes.fern(13, 4), leaf, ledges, 5, 0.6, 7), 0, 16, true);
    this.layer(new Scatter(shapes.fern(6, 2), leaf, ledges, 5, 0.6, 7), 16, Infinity, true);
    // Everything below is only for the setting with everything.
    const more = sow(plantKinds.moreFerns);
    made.moreFerns = [this.layer(new Scatter(shapes.fern(15, 5), leaf, more, 5, 0.9, 1.3), 0, 8, true, true), this.layer(new Scatter(shapes.fern(8, 3), leaf, more, 5, 0.9, 1.3), 8, Infinity, true, true)];
    const lawn = sow(plantKinds.grass);
    made.grass = [this.layer(new Scatter(shapes.grass(26), leaf, lawn, 4, 0.3, 0.5), 0, 7, true, true), this.layer(new Scatter(shapes.grass(9), leaf, lawn, 4, 0.3, 0.5), 7, 15, true, true)];
    const shadow = plantShadow(leaf, this.shared);
    for (const { scatter, thin, near } of this.layers) if (thin && near === 0) scatter.mesh.customDepthMaterial = shadow;
    return made;
  }

  private addMoss(): Shapes {
    const random = seededRandom(77);
    return [this.layer(new Scatter(shapes.mossTuft(), this.leaf(true, true), this.layout.giants.flatMap((giant) => mossOn(giant, random)), 5, 2, 0.5), 0, 13, true, true)];
  }

  setQuality(quality: Quality): void {
    this.level = qualityLevels[quality];
    this.shared.uReach.value = this.level.plantReach;
    this.wild.setQuality(quality);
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

  /** Keeps the pictures of the ground round the creature. Call when `settled` and nothing more is being made, or often. */
  follow(at: Vector3, settled: boolean): void {
    const { middle } = this;
    const { step, slack } = worldConfig.maps;
    const moved = Math.max(Math.abs(at.x - middle.x), Math.abs(at.z - middle.y)) > slack;
    if (!moved && !(settled && this.maps.stale)) return;
    if (moved) middle.set(Math.round(at.x / step) * step, Math.round(at.z / step) * step);
    this.maps.draw();
    this.shade.again();
  }

  /** Shows all the trees round a place, for a picture taken in every direction. */
  surround(eye: Vector3): void {
    this.shafts.visible = this.drift.node.visible = false;
    this.crag.update(eye, 0);
    for (const { scatter, far, thin } of this.layers) scatter.update(eye, null, 0, thin ? 0 : far > 60 ? 60 : 0);
  }

  /** @param casts whether what is in a sphere can cast a shadow that is seen. */
  update(camera: PerspectiveCamera, body: Vector3, seconds: number, under: boolean, casts: ((sphere: Sphere) => boolean) | null = null): void {
    this.shared.uWind.value += seconds;
    this.shared.uBody.value.copy(body);
    this.shared.uEye.value.copy(camera.position);
    this.shafts.visible = this.level.shafts && !under;
    this.drift.node.visible = !under;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { plants, plantReach, detail } = this.level;
    this.home.visible = Math.hypot(camera.position.x, camera.position.z) < worldConfig.home.rest + GONE;
    this.crag.update(camera.position, this.level.crag);
    for (const { scatter, near, far, thin, rich } of this.layers) {
      if (rich && !this.level.finish) {
        scatter.mesh.visible = false;
        continue;
      }
      const limit = thin ? Math.min(far * detail, plantReach + 4) : far > 60 ? far : far * detail;
      scatter.update(camera.position, this.frustum, near * detail, limit, thin ? plants : 1, casts);
    }
  }
}

function still(geometry: ReturnType<typeof shapes.fern>, material: MeshStandardMaterial, places: readonly Matrix4[]): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, places.length);
  places.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
  return mesh;
}
