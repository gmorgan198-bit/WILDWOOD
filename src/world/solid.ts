import { worldConfig } from '../data/world';
import type { PhysicsWorld } from '../physics/physicsWorld';
import { createPieceGeometry } from './geometry';
import { GROUND_SIZE } from './layout';
import { Limb } from './limb';
import type { LimbIndex } from './limbIndex';
import { createStems, type Stem, type Stems } from './stem';
import type { Layer } from './stream';
import { createVines, type Vine } from './vine';
import type { Wilds } from './wild';

const { piece: PIECE, reach } = worldConfig;
const HALF = GROUND_SIZE / PIECE / 2;

/** What can be stood on, run into and climbed beyond the first wood. New trunks join `stems`, where animals find them, and `index`, where climbing does. New vines join `vines`. */
export function solidLayer(wilds: Wilds, physics: PhysicsWorld, index: LimbIndex, stems: Stems, vines: Vine[]): Layer {
  return {
    reach: reach.solid,
    urgent: 25,
    *build(ix, iz) {
      const things = wilds.within(ix * PIECE, iz * PIECE, (ix + 1) * PIECE, (iz + 1) * PIECE);
      yield;
      const home = ix >= -HALF && ix < HALF && iz >= -HALF && iz < HALF;
      const own: Stems = { trees: [], giants: [] };
      for (const giant of things.giants) {
        own.giants.push(...createStems({ river: true, trees: [], giants: [giant] }).giants);
        yield;
      }
      own.trees.push(...createStems({ river: true, trees: things.trees, giants: [] }).trees);
      yield;
      const climbers: Limb[][] = [];
      for (const { limbs } of things.climbers) {
        climbers.push(limbs.map((limb) => new Limb(limb)));
        yield;
      }
      const undo = yield* physics.addPiece(home ? null : createPieceGeometry(ix, iz), { ...things, rocks: [...things.rocks, ...things.sunken] }, own, climbers.flat());
      yield;
      const all = [...own.trees, ...own.giants];
      for (const stem of all) {
        index.add(stem);
        yield;
      }
      for (const tree of climbers) {
        index.addTree(tree);
        yield;
      }
      const hung = climbers.flatMap((tree, i) => createVines(things.climbers[i]?.vines ?? [], tree));
      vines.push(...hung);
      stems.trees.push(...own.trees);
      stems.giants.push(...own.giants);
      return () => {
        undo();
        for (const stem of all) index.remove(stem);
        for (const tree of climbers) index.removeTree(tree);
        vines.splice(0, vines.length, ...vines.filter((vine) => !hung.includes(vine)));
        const gone = new Set<Stem>(all);
        for (const list of [stems.trees, stems.giants]) list.splice(0, list.length, ...list.filter((stem) => !gone.has(stem)));
      };
    },
  };
}
