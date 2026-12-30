/**
 * Runs dead straight at top speed, making everything that is drawn and solid as the game does on Ultra,
 * and checks that none of it is ever missing close in front. It goes by the clock, so it asks for much
 * less than it should find: about 80 m of land, 48 of what is solid, 38 of plants and 34 of grass.
 * Runs as part of: npm run check:movement
 */
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (path) => vite.ssrLoadModule(path);
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`);
};

const { BufferGeometry, MeshBasicMaterial, Vector2 } = await load('three');
const { createLayout } = await load('/src/world/layout.ts');
const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
const { Limb } = await load('/src/world/limb.ts');
const { LimbIndex } = await load('/src/world/limbIndex.ts');
const { createStems } = await load('/src/world/stem.ts');
const { Wilds } = await load('/src/world/wild.ts');
const { solidLayer } = await load('/src/world/solid.ts');
const { Stream } = await load('/src/world/stream.ts');
const { worldConfig } = await load('/src/data/world.ts');
const { WildForest } = await load('/src/render/forest/wildForest.ts');
const { GroundMaps } = await load('/src/render/forest/groundMaps.ts');
const { Scatter } = await load('/src/render/forest/scatter.ts');
const layout = createLayout();
const limbs = layout.limbs.map((d) => new Limb(d));
const stems = createStems(layout);
const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
const physics = await PhysicsWorld.create(layout, limbs, stems);
const wilds = new Wilds(layout);
const solid = solidLayer(wilds, physics, index, stems, []);
// Everything is planted for real, though nothing is drawn.
const kinds = new Proxy({}, { get(t, k) { return t[k] ??= [0, 1].map(() => new Scatter(new BufferGeometry(), new MeshBasicMaterial(), [], 10, 1, 1)); } });
const { movementConfig } = await load('/src/data/movement.ts');
const PIECE = worldConfig.piece;
const SEEN = 100;
const m = new MeshBasicMaterial();
const wild = new WildForest(wilds, kinds, { add: () => () => {} }, new GroundMaps(layout, wilds, new Vector2()), m, m, m);
wild.setQuality('ultra');
const layers = [solid, ...wild.layers];
const names = ['solid', 'land', 'maps', 'plants', 'rich', 'grass'];
const nearest = layers.map(() => SEEN);
const speed = movementConfig.speed.bolt;
for (const [fromX, fromZ, yaw] of [[100, 100, 0.8], [-300, 90, 1.9], [80, -350, 0.1], [-120, -400, 5.6]]) {
  const stream = new Stream(layers);
  stream.finish(fromX, fromZ);
  const [dx, dz] = [Math.sin(yaw) * speed, Math.cos(yaw) * speed];
  for (let i = 0; i < 60 * 12; i++) {
    const [x, z] = [fromX + (dx * i) / 60, fromZ + (dz * i) / 60];
    stream.update(x, z, worldConfig.rush.budget, dx, dz);
    if (i % 6) continue;
    // Along lines up to 40 degrees to either side, how far off the first missing square is.
    for (const [k, layer] of layers.entries()) {
      const made = stream.made.get(layer);
      for (let aside = -0.7; aside < 0.71; aside += 0.1) {
        for (let far = 0; far < nearest[k]; far += 2) {
          if (!made.has(`${Math.floor((x + Math.sin(yaw + aside) * far) / PIECE)},${Math.floor((z + Math.cos(yaw + aside) * far) / PIECE)}`)) nearest[k] = far;
        }
      }
    }
  }
  for (const layer of layers) for (const { undo } of stream.made.get(layer).values()) undo();
}
const least = { solid: 25, land: 45, maps: 45, plants: 25, rich: 25, grass: 18 };
for (const [k, name] of names.entries()) check(`${name} made in time at top speed`, nearest[k] >= least[name], `none missing nearer than ${nearest[k]} m`);
await vite.close();
if (failures) {
  console.log(`\n${failures} checks of what is ahead FAILED`);
  process.exit(1);
}
