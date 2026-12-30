/**
 * Checks the lakes without a browser: that their banks hold the water in, that nothing grows in them,
 * and that each can be swum across, dived to the bottom of and left all the way round with ordinary
 * inputs. A number after it checks only that lake. Runs as part of: npm run check:movement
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
  const { MeshStandardMaterial, ShaderMaterial, Vector3 } = await load('three');
  const { createLayout, groundHeight, rollingHeight } = await load('/src/world/layout.ts');
  const { drawnHeight } = await load('/src/world/geometry.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { River } = await load('/src/world/river.ts');
  const { Wilds } = await load('/src/world/wild.ts');
  const { solidLayer } = await load('/src/world/solid.ts');
  const { Stream } = await load('/src/world/stream.ts');
  const { lakeAt } = await load('/src/world/lake.ts');
  const { LAKES } = await load('/src/data/lakes.ts');
  const { Lakes } = await load('/src/render/water/lakes.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const wilds = new Wilds(layout);
  const vines = [];
  const stream = new Stream([solidLayer(wilds, physics, index, stems, vines)]);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const towards = (yaw, more) => ({ ...still, x: Math.sin(yaw), z: Math.cos(yaw), stickY: 1, viewYaw: yaw, sprint: true, ...more });
  const only = process.argv[2];

  { // Banks, and what stands near.
    let [low, high, standing, moved, near] = [Infinity, 0, 0, 0, Infinity];
    for (const lake of LAKES) {
      for (let x = lake.x - 60; x <= lake.x + 60; x += 0.8) for (let z = lake.z - 60; z <= lake.z + 60; z += 0.8) {
        const at = lakeAt(x, z);
        if (!at) { moved = Math.max(moved, Math.abs(groundHeight(x, z) - rollingHeight(x, z))); continue; }
        if (at.beyond > 0.9 && at.beyond < 12) low = Math.min(low, drawnHeight(x, z) - lake.level);
        if (at.beyond < 0) high = Math.max(high, drawnHeight(x, z) - lake.level);
      }
      const { giants, trees, rocks, logs, climbers } = wilds.within(lake.x - 60, lake.z - 60, lake.x + 60, lake.z + 60);
      standing += [...giants, ...trees, ...rocks, ...logs, ...climbers].filter(({ x, z }) => lakeAt(x, z, 0)).length;
      for (const { x, z } of climbers) near = Math.min(near, lakeAt(x, z, 1000).beyond);
    }
    check('banks hold the water in', low > 0, `lowest ground past the edge ${low.toFixed(2)} m above it, land in the water ${high.toFixed(2)} m above it`);
    check('nothing grows in the water', standing === 0, `${standing} trees, rocks or logs`);
    check('the rings of great trees stand as they did', near > 18, `nearest ${near === Infinity ? 'more than 60' : near.toFixed(1)} m from a shore`);
    check('land away from them is as it was', moved === 0, `moved ${moved} m`);
  }

  for (const [n, lake] of LAKES.entries()) {
    if (only !== undefined && Number(only) !== n) continue;
    const { x, z, level, name } = lake;
    // From the shore, in as far as it takes.
    const shore = (angle) => {
      let far = lake.radius * 1.3;
      while (lakeAt(x + Math.sin(angle) * far, z + Math.cos(angle) * far, 0) === null) far -= 0.1;
      return far;
    };
    stream.finish(x, z);
    const place = (px, py, pz, yaw) => {
      const c = new CharacterMovement(physics, new Vector3(px, py, pz), index, vines, new River());
      c.yaw = yaw;
      c.root.copy(c.position);
      return c;
    };
    const seen = { step: 0, low: Infinity };
    const go = (c, intent) => {
      const before = c.root.clone();
      const pace = c.velocity.length();
      stream.update(c.position.x, c.position.z, 50);
      c.step(intent, DT);
      if (process.env.WATCH && c.steps > 20 && c.root.distanceTo(before) - Math.max(pace, c.velocity.length()) * DT > 0.06) console.log(c.state, before.toArray().map((v) => v.toFixed(2)), c.root.toArray().map((v) => v.toFixed(2)), c.velocity.length().toFixed(2), 'ground', groundHeight(before.x, before.z).toFixed(2));
      // One put down in the side of a boulder is first moved out of it.
      c.steps = (c.steps ?? 0) + 1;
      if (c.steps > 20) seen.step = Math.max(seen.step, c.root.distanceTo(before) - Math.max(pace, c.velocity.length()) * DT);
      seen.low = Math.min(seen.low, c.position.y - drawnHeight(c.position.x, c.position.z));
    };

    // Run in from the bank, swim to the other side and run up out of it.
    const from = shore(0.4) + 5;
    const across = place(x + Math.sin(0.4) * from, groundHeight(x + Math.sin(0.4) * from, z + Math.cos(0.4) * from) + 0.2, z + Math.cos(0.4) * from, 0.4 + Math.PI);
    let [swam, seconds, aside, stuck] = [0, 0, 0, across.position.clone()];
    for (; seconds < 120 && !(swam > 5 && !across.swimmer.active && across.grounded && !lakeAt(across.position.x, across.position.z, 0.5)); seconds += DT) {
      const goal = [x - Math.sin(0.4) * (lake.radius + 25), z - Math.cos(0.4) * (lake.radius + 25)];
      // Goes round whatever it is stopped by, as a player would.
      if (Math.floor(seconds / DT) % 45 === 44) {
        if (across.position.distanceTo(stuck) < 0.35) aside = aside ? 0 : 1.3;
        else if (aside) aside = 0;
        stuck = across.position.clone();
      }
      go(across, towards(Math.atan2(goal[0] - across.position.x, goal[1] - across.position.z) + aside, { actionPressed: ['hold'].includes(across.rock.phase) || across.climber.phase === 'hold' }));
      if (across.swimmer.active) swam += DT;
    }
    check(`${name}: swum across`, seconds < 120 && swam > 8, `${swam.toFixed(0)} s in the water, ${seconds.toFixed(0)} in all`);

    // Down to the deepest place and up again.
    let [deepest, dx, dz] = [0, x, z];
    for (let px = x - lake.radius; px < x + lake.radius; px++) for (let pz = z - lake.radius; pz < z + lake.radius; pz++) {
      if (lakeAt(px, pz, -2) && level - groundHeight(px, pz) > deepest && wilds.within(px - 6, pz - 6, px + 6, pz + 6).sunken.every((rock) => Math.hypot(rock.x - px, rock.z - pz) > rock.size[0] * 0.8)) [deepest, dx, dz] = [level - groundHeight(px, pz), px, pz];
    }
    const diver = place(dx, level - 0.2, dz, 0);
    for (let i = 0; i < 60; i++) go(diver, still);
    let [down, up] = [0, 0];
    while (down < 30 && diver.position.y > groundHeight(diver.position.x, diver.position.z) + 0.5) { go(diver, { ...still, crouchHeld: true }); down += DT; }
    const reached = level - diver.position.y;
    while (up < 40 && diver.position.y < level - 0.7) { go(diver, { ...still, jumpHeld: true }); up += DT; }
    check(`${name}: dived to the bottom and back`, down < 30 && up < 40 && reached > lake.depth * 0.7, `${reached.toFixed(1)} m down in ${down.toFixed(0)} s, up in ${up.toFixed(0)}`);

    // Out of the water, all the way round.
    const shut = [];
    for (let k = 0; k < 24; k++) {
      const angle = (k / 24) * Math.PI * 2;
      const start = shore(angle) - 5;
      const [px, pz] = [x + Math.sin(angle) * start, z + Math.cos(angle) * start];
      const c = place(px, level - 0.3, pz, angle);
      let [t, last, turn] = [0, c.position.clone(), 0];
      while (t < 25 && !(c.grounded && !c.swimmer.active && lakeAt(c.position.x, c.position.z, 1.5) === null)) {
        if (Math.floor(t / DT) % 45 === 44) { turn = c.position.distanceTo(last) < 0.3 ? 1.2 * (turn > 0 ? -1 : 1) : 0; last = c.position.clone(); }
        go(c, towards(angle + turn, { actionPressed: c.rock.phase === 'hold' || c.climber.phase === 'hold' }));
        t += DT;
      }
      if (t >= 25) shut.push(`${k} ${c.state} ${c.position.x.toFixed(1)},${c.position.z.toFixed(1)}`);
    }
    check(`${name}: a way out all round`, shut.length === 0, shut.length ? `not at ${shut.join('; ')}` : '24 of 24');
    check(`${name}: nothing jumps`, seen.step < 0.12 && seen.low > -0.35, `largest leap in a step ${seen.step.toFixed(3)} m, lowest ${seen.low.toFixed(2)} m from the ground`);
  }

  if (only === undefined || only === '0') { // What is drawn, made for real though nothing is shown.
    const water = { forLake: () => new ShaderMaterial() };
    const shared = new Proxy({}, { get: () => ({ value: 0 }) });
    const lakes = new Lakes(wilds, shared, new MeshStandardMaterial(), water, () => {});
    let [longest, whole, pieces, plants, away] = [0, 0, 0, 0, 0];
    for (const lake of LAKES) for (let ix = Math.floor((lake.x - 40) / 40); ix * 40 < lake.x + 40; ix++) for (let iz = Math.floor((lake.z - 40) / 40); iz * 40 < lake.z + 40; iz++) {
      const quick = [];
      for (let go = 0; go < 3; go++) {
        const work = lakes.layer.build(ix, iz);
        for (let step = 0; ; step++) {
          const began = performance.now();
          const { done, value } = work.next();
          quick[step] = Math.min(quick[step] ?? Infinity, performance.now() - began);
          if (!done) continue;
          if (go === 0) for (const mesh of lakes.node.children) if (mesh.count) plants += mesh.count;
          value();
          break;
        }
      }
      away = Math.max(away, lakes.node.children.length);
      longest = Math.max(longest, ...quick);
      whole += quick.reduce((sum, took) => sum + took, 0);
      pieces++;
    }
    check('drawing them is made in short steps', longest < 12 && away === 0, `${(whole / pieces).toFixed(0)} ms for a piece, the longest step ${longest.toFixed(1)} ms, ${plants} plants and boulders, ${away} left behind`);
  }
} finally {
  await vite.close();
}
if (failures) {
  console.log(`\n${failures} lake checks FAILED`);
  process.exit(1);
}
