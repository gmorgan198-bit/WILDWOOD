import { MathUtils, Vector3 } from 'three';
import { movementConfig } from '../data/movement';
import { wildlifeConfig as config } from '../data/wildlife';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { seededRandom } from '../world/layout';
import type { Limb } from '../world/limb';
import type { Stem, Stems } from '../world/stem';
import type { Dweller, Watcher } from './animal';
import { Bird } from './birds';
import { Butterfly, createSoarers, Dragonfly, type Soarer } from './insects';
import { Places } from './places';
import { Squirrel } from './squirrels';

interface Kind { readonly animals: readonly Dweller[]; readonly far: number; readonly arrive: readonly [number, number] }

/** Most new homes looked for in one update, so arriving somewhere new costs little. */
const LOOKS = 2;

/**
 * Every animal, and what each is doing. They notice the creature, but nothing in the game
 * depends on them, so they keep time with the picture and not with the physics.
 */
export class Wildlife {
  readonly birds: readonly Bird[];
  readonly squirrels: readonly Squirrel[];
  readonly butterflies: readonly Butterfly[];
  readonly dragonflies: readonly Dragonfly[];
  readonly soarers: readonly Soarer[];
  private readonly random = seededRandom(41);
  private readonly watcher: Watcher & { position: Vector3 } = { position: new Vector3(), alarm: 0 };
  private readonly kinds: readonly Kind[];
  private turn = 0;

  constructor(physics: PhysicsWorld, limbs: readonly Limb[], stems: Stems) {
    const { random } = this;
    const places = new Places(physics, limbs, stems.giants);
    const all = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make);
    const trees = [...stems.trees, ...stems.giants];
    const taken = (tree: Stem): boolean => this.squirrels.some((other) => other.awake && Math.hypot(other.tree.foot.x - tree.foot.x, other.tree.foot.z - tree.foot.z) < config.squirrels.apart);
    this.birds = all(config.birds.count, () => new Bird(random, places));
    this.squirrels = all(config.squirrels.count, () => new Squirrel(random, places, trees, taken));
    this.butterflies = all(config.butterflies.count, () => new Butterfly(random, places));
    this.dragonflies = all(config.dragonflies.count, () => new Dragonfly(random, places));
    this.soarers = createSoarers(random);
    this.kinds = [
      { animals: this.birds, ...config.birds }, { animals: this.squirrels, ...config.squirrels },
      { animals: this.butterflies, ...config.butterflies }, { animals: this.dragonflies, ...config.dragonflies },
    ];
  }

  /** @param heading the way the creature faces, where most newcomers turn up. @param alarm how much of a stir the creature is making, 0 to 1. @param share of them that are about at this time of day. */
  update(creature: Vector3, heading: number, alarm: number, seconds: number, share = 1): void {
    // After a pause everything carries on from where it was.
    const step = Math.min(seconds, 0.05);
    this.watcher.position.copy(creature);
    this.watcher.alarm = Math.min(alarm, 1);
    for (const { animals, far } of this.kinds) {
      const most = Math.round(animals.length * share);
      for (const [i, animal] of animals.entries()) {
        if (!animal.awake) continue;
        const away = Math.hypot(animal.at.x - creature.x, animal.at.z - creature.z);
        // Gone for the night, once far enough off not to be seen going.
        const leaving = i >= most && (away > config.bedtime.away || animal.grown < 1);
        animal.awake = away < far && !(leaving && animal.grown === 0);
        animal.grown = MathUtils.clamp(animal.grown + step * (leaving ? -config.bedtime.fade : 1.5), 0, 1);
        animal.update(this.watcher, step);
      }
    }
    for (const [i, soarer] of this.soarers.entries()) {
      soarer.grown = MathUtils.clamp(soarer.grown + (i < Math.round(this.soarers.length * share) ? step : -step) * 0.3, 0, 1);
      soarer.awake = soarer.grown > 0;
      soarer.update(this.watcher, step);
    }
    for (let look = 0; look < LOOKS; look++) this.arrive(creature, heading, share);
  }

  /** One look for a new home for an animal that was left behind. */
  private arrive(creature: Vector3, heading: number, share: number): void {
    this.turn = (this.turn + 1) % this.kinds.length;
    const { animals, arrive: [near, far] } = this.kinds[this.turn] as Kind;
    const animal = animals.find(({ awake }, i) => !awake && i < Math.round(animals.length * share));
    if (!animal) return;
    const [away, angle] = [Math.sqrt(MathUtils.lerp(near * near, far * far, this.random())), heading + (this.random() * 2 - 1) * (this.random() < 0.7 ? 0.8 : Math.PI)];
    const [x, z] = [creature.x + Math.sin(angle) * away, creature.z + Math.cos(angle) * away];
    if (Math.hypot(x, z) > movementConfig.worldRadius || !animal.settle(x, z)) return;
    // A place it was given may still be close by.
    if (Math.hypot(animal.at.x - creature.x, animal.at.z - creature.z) < near * 0.6) return;
    animal.awake = true;
    animal.grown = 0;
  }
}
