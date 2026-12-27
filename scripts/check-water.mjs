/**
 * Checks the river and swimming without a browser: that floating, drag and currents
 * behave, that nothing jumps, and that every part of the river can be played with
 * ordinary inputs. Runs as part of: npm run check:movement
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
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { createVines } = await load('/src/world/vine.ts');
  const { River } = await load('/src/world/river.ts');
  const { RIVER, LOWER, UPPER, STREAM } = await load('/src/data/river.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const vines = createVines(layout.vines, limbs);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const make = (x, y, z) => { const c = new CharacterMovement(physics, new Vector3(x, y, z), index, vines, new River()); c.root.copy(c.position); return c; };
  const towards = (yaw, push, more) => ({ ...still, x: Math.sin(yaw) * push, z: Math.cos(yaw) * push, stickY: push, viewYaw: yaw, ...more });
  const heading = (c, x, z) => Math.atan2(x - c.position.x, z - c.position.z);
  const run = (c, seconds, intent, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      c.step(typeof intent === 'function' ? intent(i) : intent, DT);
      if (each?.(i) === true) break;
    }
    return c;
  };
  const watch = (c) => {
    const place = c.root.clone(), turn = c.attitude.clone();
    const seen = { step: 0, turn: 0 };
    return Object.assign(() => {
      seen.step = Math.max(seen.step, c.root.distanceTo(place));
      seen.turn = Math.max(seen.turn, c.attitude.angleTo(turn));
      place.copy(c.root); turn.copy(c.attitude);
    }, { seen });
  };
  const degrees = (a) => ((a * 180) / Math.PI).toFixed(1);
  const node = (name) => RIVER.find((n) => n.name === name);
  const [pool, rapids, pond, ford] = ['waterfall pool', 'rapids', 'still pond', 'ford'].map(node);
  const bend = RIVER.filter((n) => n.name === 'deep bend')[1];
  /** Afloat and settled in the pond, which has no current. */
  const afloat = (at = pond, seconds = 3) => run(make(at.x, LOWER + 0.1, at.z), seconds, still);

  { // The stretches really differ.
    const river = new River();
    const told = RIVER.map(({ name, x, z }) => { const w = river.read(x, LOWER, z); return { name, deep: LOWER - groundHeight(x, z), flow: Math.hypot(w.flowX, w.flowZ) }; });
    const deep = told.map((t) => t.deep), flow = told.map((t) => t.flow);
    check('depths and currents differ along the river', Math.min(...deep) < 0.35 && Math.max(...deep) > 2.7 && Math.min(...flow) < 0.05 && Math.max(...flow) > 1.6, told.map((t) => `${t.name} ${t.deep.toFixed(1)} m ${t.flow.toFixed(1)} m/s`).join(', '));
  }
  { // Floats at one height, with its back out, and rides the small waves.
    const c = afloat();
    let low = 9, high = -9, wet = [9, 0];
    run(c, 8, still, () => { low = Math.min(low, c.swimmer.depth); high = Math.max(high, c.swimmer.depth); wet = [Math.min(wet[0], c.swimmer.submerged), Math.max(wet[1], c.swimmer.submerged)]; });
    check('floats steadily with its back out', c.state === 'float' && high - low < 0.045 && wet[0] > 0.55 && wet[1] < 0.8, `${c.state}, ${(wet[0] * 100).toFixed(0)} to ${(wet[1] * 100).toFixed(0)}% under, bobs ${((high - low) * 100).toFixed(1)} cm`);
  }
  { // Speeds, and that they build and fade rather than switch.
    const speedOf = (more, held) => {
      const c = make(bend.x + 3, LOWER + 0.1, bend.z);
      run(c, 2, still);
      if (held) run(c, 0.9, { ...still, crouchHeld: true });
      let first = 0;
      const water = () => c.swimmer.read(c.position.x, c.position.y + 0.26, c.position.z);
      const through = () => { const w = water(); return Math.hypot(c.velocity.x - (w?.flowX ?? 0), c.velocity.z - (w?.flowZ ?? 0)); };
      let last = through();
      run(c, 1.9, () => towards(-Math.PI / 2, 1, more), () => { first = Math.max(first, Math.abs(through() - last)); last = through(); });
      return { speed: last, first, state: c.state, c };
    };
    const [paddle, fast, under, underFast] = [speedOf({}), speedOf({ sprint: true }), speedOf({}, true), speedOf({ sprint: true }, true)];
    check('paddles, and faster with sprint', paddle.state === 'paddle' && paddle.speed > 1.1 && paddle.speed < 1.7 && fast.speed > paddle.speed + 0.5, `${paddle.speed.toFixed(2)} and ${fast.speed.toFixed(2)} m/s`);
    check('swims faster under water than on it', under.state === 'swim' && under.speed > paddle.speed + 0.3 && underFast.speed > fast.speed + 0.4, `${under.speed.toFixed(2)} and ${underFast.speed.toFixed(2)} m/s`);
    check('swimming speed builds smoothly', Math.max(paddle.first, fast.first, under.first, underFast.first) < 0.2, `at most ${Math.max(paddle.first, fast.first, under.first, underFast.first).toFixed(3)} m/s a step`);
    const c = fast.c, before = c.horizontalSpeed;
    run(c, 0.5, still);
    check('keeps gliding when it stops paddling', c.horizontalSpeed > before * 0.35 && c.horizontalSpeed < before, `${before.toFixed(2)} to ${c.horizontalSpeed.toFixed(2)} m/s in half a second`);
  }
  { // Turns evenly.
    const turned = (side) => { const c = afloat(); c.swimmer.yaw = 0; let sum = 0, last = 0; run(c, 1, () => towards(c.yaw + side, 1), () => { sum += Math.atan2(Math.sin(c.yaw - last), Math.cos(c.yaw - last)); last = c.yaw; }); return sum; };
    const [left, right] = [turned(1), turned(-1)];
    check('turns both ways alike', left > 1.5 && Math.abs(left + right) < 0.05, `${degrees(left)} and ${degrees(right)} degrees in 1 s`);
  }
  { // Dive, hold depth, come up.
    const c = afloat(bend);
    const look = watch(c);
    run(c, 1.2, { ...still, crouchHeld: true }, look);
    const down = c.swimmer.depth;
    run(c, 1, still, look);
    const from = c.swimmer.depth;
    run(c, 3, still, look);
    const held = c.swimmer.depth, state = c.state;
    let up = 0;
    run(c, 5, { ...still, jumpHeld: true }, () => { look(); up += DT; return c.swimmer.active && c.swimmer.depth < 0.2; });
    run(c, 1.5, still, look);
    check('dives', down > 0.9 && state === 'swim', `${down.toFixed(2)} m down in 1.2 s`);
    check('stays down when Dive is let go', Math.abs(held - from) < 0.35, `drifts ${((from - held) * 100).toFixed(0)} cm in 3 s`);
    check('comes back up and floats', up < 2 && c.state === 'float', `${up.toFixed(1)} s, ${c.state}`);
    check('diving never jerks', look.seen.step < 0.08 && look.seen.turn < 0.1, `largest step ${look.seen.step.toFixed(3)} m, turn ${degrees(look.seen.turn)} degrees`);
  }
  { // Never through the bottom.
    let worst = 9;
    for (const at of RIVER) {
      const c = afloat(at, 1);
      run(c, 4, { ...still, crouchHeld: true }, () => { worst = Math.min(worst, c.position.y - physics.floorBelow(c.position.x, c.position.y + 0.8, c.position.z, 9)); });
    }
    check('never through the bottom', worst > -0.03, `lowest ${(worst * 100).toFixed(1)} cm`);
  }
  { // Currents: carried downstream, and the rapids beat an ordinary paddle but not a sprint.
    const c = make(rapids.x + 1.5, LOWER + 0.1, rapids.z);
    run(c, 0.5, still);
    const x = c.position.x;
    run(c, 4, still);
    const drift = x - c.position.x;
    // Kept in the middle by steering, a little upstream of the rocks.
    const against = (sprint) => { const s = make(1.2, LOWER + 0.1, -23.8); run(s, 1.5, () => towards(heading(s, 3, -23.4), 1, { sprint })); const from = s.position.x; run(s, 1, () => towards(heading(s, 6, -23.2), 1, { sprint })); return s.position.x - from; };
    const [slow, fast] = [against(false), against(true)];
    check('a current carries it along', drift > 1.5, `${drift.toFixed(1)} m in 4 s`);
    check('the rapids beat a paddle, not a sprint', slow < 0.15 && fast > 0.3, `${slow.toFixed(2)} and ${fast.toFixed(2)} m in 1 s`);
    const p = afloat(pond, 2), from = p.position.clone();
    run(p, 10, still);
    check('still water is still', Math.hypot(p.position.x - from.x, p.position.z - from.z) < 0.05, `${(Math.hypot(p.position.x - from.x, p.position.z - from.z) * 100).toFixed(1)} cm in 10 s`);
  }
  { // Every entry from every side, and out again up the bank.
    let entered = 0, out = 0, tries = 0, worst = { step: 0, turn: 0 }, flicker = 0;
    const stuck = [];
    for (const at of [pool, bend, pond, node('glide')]) for (let side = 0; side < 8; side++) {
      const a = (side / 8) * Math.PI * 2;
      const [x, z] = [at.x + Math.sin(a) * (at.half + 3), at.z + Math.cos(a) * (at.half + 3)];
      // Only from dry, open ground: not off the cliff or further along the river.
      if (groundHeight(x, z) > 1.2 || new River().read(x, LOWER, z)) continue;
      const c = run(make(x, groundHeight(x, z) + 0.4, z), 1, still);
      tries++;
      const look = watch(c);
      run(c, 8, () => towards(heading(c, at.x, at.z), 1), () => { look(); return c.swimmer.active && Math.hypot(c.position.x - at.x, c.position.z - at.z) < 0.8; });
      if (c.swimmer.active) entered++;
      let changes = 0, was = c.swimmer.active;
      run(c, 14, () => towards(heading(c, x, z), 1), () => { look(); if (c.swimmer.active !== was) { changes++; was = c.swimmer.active; } return c.grounded && c.wading === 0; });
      if (c.grounded && c.wading === 0) out++; else stuck.push(`${at.name} ${side} ${c.state} ${c.position.toArray().map((v) => v.toFixed(1))}`);
      flicker = Math.max(flicker, changes);
      for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], look.seen[key]);
    }
    check('walks in and swims from every bank', entered === tries && tries > 15, `${entered} of ${tries}`);
    check('swims back and walks out', out === tries, `${out} of ${tries}${stuck.length ? `: ${stuck.join('; ')}` : ''}`);
    check('going in and out never snaps', worst.step < 0.12 && worst.turn < 0.15 && flicker <= 3, `largest step ${worst.step.toFixed(3)} m, turn ${degrees(worst.turn)} degrees, ${flicker} changes at most`);
  }
  { // Shallow water is waded, not swum.
    const c = run(make(ford.x - 1, 0.2, ford.z - 5.2), 1.5, still);
    let swam = 0, slowest = 9;
    run(c, 12, () => towards(heading(c, ford.x - 1, ford.z + 7), 1), (i) => { if (c.swimmer.active) swam++; if (c.wading > 0.2 && i > 60) slowest = Math.min(slowest, c.horizontalSpeed); return c.position.z > ford.z + 5; });
    check('wades across the ford', swam === 0 && c.position.z > ford.z + 4.5, `slows to ${slowest.toFixed(2)} m/s, ${c.state}`);
  }
  { // Leaping out, from the bank side of deep water.
    const c = afloat(pond);
    run(c, 1.2, () => towards(0, 1));
    const y = c.position.y;
    c.step(towards(0, 1, { jumpPressed: true, jumpHeld: true }), DT);
    let top = y;
    run(c, 1, towards(0, 1, { jumpHeld: true }), () => { top = Math.max(top, c.position.y); });
    check('leaps out of the water', top - y > 0.5, `${(top - y).toFixed(2)} m up`);
  }
  { // From the top of the waterfall into the pool: a real plunge, then back to the surface.
    const c = run(make(34, UPPER + 0.9, -25.7), 1.5, still);
    const top = c.position.y, look = watch(c);
    let deepest = 0, hit = 0;
    run(c, 3.5, () => towards(heading(c, 26, -26.6), 1, { sprint: true, jumpHeld: true, jumpPressed: c.position.x < 31.1 && c.grounded }), () => { look(); if (c.swimmer.active) { deepest = Math.max(deepest, c.swimmer.depth); hit ||= c.splashSpeed; } return c.swimmer.active; });
    run(c, 1, still, () => { look(); deepest = Math.max(deepest, c.swimmer.depth); });
    run(c, 4, still, look);
    check('jumps off the falls, plunges and floats up', top > UPPER && hit > 5 && deepest > 0.7 && c.state === 'float', `${hit.toFixed(1)} m/s in, ${deepest.toFixed(2)} m deep, then ${c.state}`);
    check('the plunge never snaps', look.seen.step < 0.3 && look.seen.turn < 0.2, `largest step ${look.seen.step.toFixed(3)} m, turn ${degrees(look.seen.turn)} degrees`);
  }
  { // Swept over the falls from the stream, without touching the controls.
    const c = make(37, UPPER + 0.1, STREAM.z);
    let went = false;
    run(c, 16, still, () => { went ||= c.position.y < 0; });
    check('the stream carries it over the falls', went, `${c.state} at x ${c.position.x.toFixed(1)}, height ${c.position.y.toFixed(1)}`);
  }
  { // Under the falls it is pushed down and out, never held.
    const c = make(29.1, LOWER + 0.1, -28);
    let deepest = 0;
    run(c, 10, still, () => { deepest = Math.max(deepest, c.swimmer.depth); });
    check('the waterfall pushes it down and away', deepest > 0.4 && c.position.x < 28, `${deepest.toFixed(2)} m down, ends ${(29.2 - c.position.x).toFixed(1)} m clear`);
  }
  { // The whole river in one go: walk in, swim, dive, surface, ride the current, climb out.
    const c = run(make(17.5, 1, -19.4), 1.5, still), story = [], look = watch(c);
    const log = () => { look(); if (story.at(-1) !== c.state) story.push(c.state); };
    run(c, 10, () => towards(heading(c, 24, -27), 1), () => { log(); return c.position.x > 23.5; });
    run(c, 1, () => towards(-Math.PI / 2, 1, { crouchHeld: true }), log);
    run(c, 1.2, () => towards(-Math.PI / 2, 1), log);
    run(c, 2, () => towards(-Math.PI / 2, 0.6, { jumpHeld: true }), () => { log(); return c.swimmer.depth < 0.2; });
    // Downstream through the ford and rapids to the bend, then ashore.
    for (const [x, z] of [[17.5, -26.6], [11, -24.4], [7.5, -23.2], [1, -23.6], [-4, -25.2]]) run(c, 14, () => towards(heading(c, x, z), 1), () => { log(); return Math.hypot(c.position.x - x, c.position.z - z) < 1; });
    const reached = c.position.x < -2.5;
    run(c, 14, () => towards(0, 1), () => { log(); return c.grounded && c.wading === 0; });
    const wanted = ['paddle', 'swim', 'paddle', 'jog'];
    let at = 0;
    for (const state of story) if (state === wanted[at]) at++;
    check('full river run: in, swim, dive, surface, current, out', reached && c.grounded && c.wading === 0 && at === wanted.length, `ends ${c.state}: ${story.join(' ')}`);
    check('full river run: nothing jumps', look.seen.step < 0.2 && look.seen.turn < 0.2, `largest step ${look.seen.step.toFixed(3)} m, turn ${degrees(look.seen.turn)} degrees`);
  }
  { // Six minutes of frantic play all over the river and the hill.
    let seed = 11, bad = 0, worst = { step: 0, turn: 0 }, where = '', deepest = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), seen = new Set();
    let c = null, look = null, now = null, inside = 0;
    const middle = new Vector3(), out = new Vector3();
    for (let i = 0; i < 360 * 60; i++) {
      if (i % 900 === 0) { const x = -40 + random() * 84, z = -36 + random() * 20; c = make(x, groundHeight(x, z) + 0.6 + random() * 5, z); look = watch(c); }
      if (i % 30 === 0) { const a = random() * 7; now = towards(a, random() < 0.15 ? 0 : random(), { sprint: random() < 0.5, crouchHeld: random() < 0.3, jumpHeld: random() < 0.4 }); }
      const tree = c.onTree;
      look.seen.turn = look.seen.step = 0;
      c.step({ ...now, jumpPressed: random() < 0.025 }, DT);
      look();
      seen.add(c.state);
      if (!tree && !c.onTree && look.seen.turn > worst.turn && look.seen.turn < 1) { worst.turn = look.seen.turn; where = c.state; }
      worst.step = Math.max(worst.step, look.seen.step);
      // From the middle of the body: from any higher, a rock it is swimming beneath looks like the floor.
      middle.copy(c.position).setY(c.position.y + 0.26);
      if (physics.overlap(middle, 0.05, out) > 0.05) inside++;
      const floor = physics.floorBelow(middle.x, middle.y, middle.z, 60);
      if (!Number.isFinite(c.position.x + c.attitude.w) || floor === null || c.position.y < floor - 0.2) { bad++; deepest = Math.max(deepest, floor === null ? 99 : floor - c.position.y); }
    }
    check('random water play: never lost', bad === 0 && inside === 0, `${bad} bad steps, ${inside} inside something solid${bad ? `, ${deepest.toFixed(2)} m` : ''}`);
    check('random water play: no snapping', worst.step < 0.42 && worst.turn < 0.35, `largest step ${worst.step.toFixed(3)} m, turn ${degrees(worst.turn)} degrees in ${where}`);
    check('random water play: every state seen', ['float', 'paddle', 'swim', 'rise', 'jog'].every((s) => seen.has(s)), `${seen.size} states`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} failed` : '\nAll water checks passed');
process.exit(failures ? 1 : 0);
