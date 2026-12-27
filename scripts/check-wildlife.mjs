/**
 * Checks the animals without a browser: that they keep out of trunks and the ground, never jump
 * from place to place, get out of the creature's way and settle again, and cost little.
 * Runs as part of: npm run check:movement
 * A number starts it that far round the route, which gives every animal a different day.
 */
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (path) => vite.ssrLoadModule(path);
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`);
};

try {
  const { Vector3 } = await load('three');
  const { createLayout, groundHeight } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { Wildlife } = await load('/src/wildlife/wildlife.ts');
  const { wildlifeConfig } = await load('/src/data/wildlife.ts');
  const { forestConfig } = await load('/src/data/forest.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  let clock = performance.now();
  const wild = new Wildlife(physics, limbs, stems);
  const making = performance.now() - clock;
  const { birds, squirrels, butterflies, dragonflies, soarers } = wild;

  // The creature goes round every trail at a jog, sprints some of it and stops now and then.
  const route = forestConfig.trails.flatMap((trail) => [...trail, ...[...trail].reverse()]);
  const creature = new Vector3(), last = new Map(), normal = new Vector3();
  const kinds = { birds, squirrels, butterflies, dragonflies };
  const worst = Object.fromEntries(Object.keys(kinds).map((kind) => [kind, { speed: 0, turn: 0, inside: 9, under: 0, awake: 0, close: 9, where: '' }]));
  let leg = Number(process.argv.find((arg) => /^\d+$/.test(arg)) ?? 0) % route.length, along = 0, frames = 0, slowest = 0, spent = 0, flights = 0, climbs = 0, came = 0;
  const DT = 1 / 60;
  const was = new Map();
  const crowd = { birds: 0, squirrels: 0, butterflies: 0 };
  for (let i = 0; i < 60 * 240; i++) {
    const [[ax, az], [bx, bz]] = [route[leg], route[(leg + 1) % route.length]];
    const stopped = i % 1500 > 1000, speed = stopped ? 0 : i % 1500 > 600 ? 5.2 : 1.55;
    along += (speed * DT) / Math.max(Math.hypot(bx - ax, bz - az), 0.1);
    if (along >= 1) { along = 0; leg = (leg + 1) % route.length; }
    creature.set(ax + (bx - ax) * along, 0, az + (bz - az) * along);
    creature.y = groundHeight(creature.x, creature.z);
    clock = performance.now();
    wild.update(creature, Math.atan2(bx - ax, bz - az), speed / 5.2, DT);
    const took = performance.now() - clock;
    spent += took; frames++;
    if (i > 300) slowest = Math.max(slowest, took);
    if (i > 600) for (const kind of Object.keys(crowd)) crowd[kind] += kinds[kind].filter((it) => it.awake).length;
    for (const [kind, animals] of Object.entries(kinds)) {
      const seen = worst[kind];
      for (const animal of animals) {
        if (!animal.awake) { last.delete(animal); continue; }
        seen.awake++;
        // Moved house: a new start, too small to be seen.
        if (animal.grown === 0) { last.delete(animal); was.delete(animal); }
        const before = last.get(animal);
        if (before) {
          const fast = before.at.distanceTo(animal.at) / DT, turned = before.turn.angleTo(animal.turn);
          if (fast > seen.speed) { seen.speed = fast; seen.where = `${animal.doing ?? animal.flying ?? ''} ${animal.at.toArray().map((v) => v.toFixed(1))}`; }
          seen.turn = Math.max(seen.turn, turned);
          before.at.copy(animal.at); before.turn.copy(animal.turn);
        } else last.set(animal, { at: animal.at.clone(), turn: animal.turn.clone() });
        seen.close = Math.min(seen.close, animal.at.distanceTo(creature));
        if (!Number.isFinite(animal.at.x + animal.turn.w + animal.pose[0] + animal.pose[1])) seen.inside = -9;
        if (i % 3) continue;
        for (const limb of index.near(animal.at)) {
          const gap = limb.gap(animal.at);
          if (gap < seen.inside) { seen.inside = gap; seen.in = `${limb.data.name} ${animal.doing ?? animal.flying ?? ''}`; }
        }
        const floor = physics.floorBelow(animal.at.x, animal.at.y + 0.6, animal.at.z, 60);
        // Starting inside something says nothing: a rock or log may hang over it. Then its own place must be clear.
        if (floor !== null && floor > animal.at.y + 0.599) {
          if (physics.overlap(new Vector3(animal.at.x, animal.at.y + 0.08, animal.at.z), 0.02, normal) > 0.05) seen.under = 1;
        } else if (floor !== null && kind !== 'dragonflies') seen.under = Math.max(seen.under, floor - animal.at.y);
      }
    }
    for (const bird of birds) { if (bird.flying && !was.get(bird)) flights++; was.set(bird, bird.flying); }
    for (const it of squirrels) {
      if (it.onTrunk && !was.get(it)) climbs++;
      if (!it.onTrunk && was.get(it)) came++;
      was.set(it, it.onTrunk);
    }
  }
  if (process.argv.includes('--detail')) console.log(worst);
  const met = Object.fromEntries(Object.entries(crowd).map(([kind, sum]) => [kind, sum / (frames - 601)]));
  check('the wood is lived in wherever the creature goes', met.birds > wildlifeConfig.birds.count * 0.7 && met.squirrels > 3 && met.butterflies > wildlifeConfig.butterflies.count * 0.7,
    `on average ${met.birds.toFixed(0)} birds, ${met.squirrels.toFixed(1)} squirrels and ${met.butterflies.toFixed(0)} butterflies about, made in ${making.toFixed(0)} ms`);
  const { birds: b, squirrels: s, butterflies: f, dragonflies: d } = worst;
  check('birds fly between perches', flights > 40 && b.speed < 14 && b.turn < 0.6, `${flights} flights, fastest ${b.speed.toFixed(1)} m/s, turn ${b.turn.toFixed(2)} a frame (${b.where})`);
  check('birds keep out of trunks and the ground', b.inside > -0.05 && b.under < 0.05, `nearest ${b.inside.toFixed(3)} m (${b.in}), ${b.under.toFixed(3)} m under`);
  check('squirrels climb out of the way and come back', climbs >= 10 && came >= 8, `${climbs} times up, ${came} down`);
  check('squirrels never jump about', s.speed < 6 && s.turn < 0.6, `fastest ${s.speed.toFixed(1)} m/s, turn ${s.turn.toFixed(2)} a frame (${s.where})`);
  check('squirrels stay on the bark and the ground', s.inside > -0.06 && s.under < 0.08, `${s.inside.toFixed(3)} m (${s.in}), ${s.under.toFixed(3)} m under`);
  check('insects fly smoothly in the open', f.speed < 5 && d.speed < 14 && f.inside > 0 && d.inside > -0.02 && f.under < 0.05 && d.under < 0.05, `${f.speed.toFixed(1)} and ${d.speed.toFixed(1)} m/s, nearest a trunk ${f.inside.toFixed(2)} and ${d.inside.toFixed(2)} m, ${Math.max(f.under, d.under).toFixed(2)} m under`);
  check('the animals cost little', spent / frames < 0.5, `${(spent / frames).toFixed(3)} ms a frame on average, ${slowest.toFixed(1)} at most, ${((b.awake + s.awake + f.awake + d.awake) / frames).toFixed(0)} awake`);
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} wildlife checks FAILED` : '\nAll wildlife checks passed');
process.exit(failures ? 1 : 0);
