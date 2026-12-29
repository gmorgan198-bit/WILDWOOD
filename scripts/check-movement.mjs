/**
 * Drives the real movement code through set pieces without a browser and fails
 * if the feel or stability numbers drift. Run with: npm run check:movement
 */
import fs from 'node:fs';
import { createServer } from 'vite';
import { NOTE_EVERY, playApproved } from './approved-moves.mjs';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (path) => vite.ssrLoadModule(path);
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`);
};

try {
  const { MathUtils, Vector3 } = await load('three');
  const { createLayout } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { movementConfig: config } = await load('/src/data/movement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { climbingConfig } = await load('/src/data/climbing.ts');
  // The land as it was when the approved play was recorded. check-water.mjs plays in the full world.
  const layout = createLayout(false);
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  // The land as it was is only the first wood, with nothing beyond it to come down on.
  (await load('/src/data/movement.ts')).movementConfig.worldRadius = 60;
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const spawn = (x = 0, z = 0, y = 3) => new CharacterMovement(physics, new Vector3(x, y, z), index);
  const run = (c, seconds, intent, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      c.step(typeof intent === 'function' ? intent(i) : { ...still, ...intent }, DT);
      each?.(c, i);
    }
    return c;
  };
  /** A 55 m straight run that stays clear of every obstacle. */
  const clearLane = () => {
    const solid = [...layout.trees, ...layout.limbs.flatMap(({ points }) => points.map(([x, , z]) => ({ x, z }))), ...layout.rocks, ...[...layout.blocks, ...layout.logs].map(({ position: [x, , z] }) => ({ x, z }))];
    for (let yaw = 0; yaw < Math.PI; yaw += 0.02) {
      for (let across = -30; across <= 30; across++) {
        const x = Math.cos(yaw) * across - Math.sin(yaw) * 27, z = -Math.sin(yaw) * across - Math.cos(yaw) * 27;
        const far = (o) => {
          const along = MathUtils.clamp((o.x - x) * Math.sin(yaw) + (o.z - z) * Math.cos(yaw), 0, 55);
          return Math.hypot(o.x - x - Math.sin(yaw) * along, o.z - z - Math.cos(yaw) * along);
        };
        if (solid.every((o) => far(o) > 1.5)) return { x, z, yaw };
      }
    }
    throw new Error('no clear lane');
  };
  const settled = (x, z, y) => run(spawn(x, z, y), 1.5, {});

  { // Standing still must be perfectly still.
    const c = settled();
    const from = c.position.clone();
    run(c, 3, {});
    check('no drift at rest', c.position.distanceTo(from) < 1e-4 && c.state === 'idle', `${c.position.distanceTo(from).toExponential(1)} m, ${c.state}`);
  }
  { // Gait speeds and smooth acceleration.
    for (const [name, intent, speed, seconds = 2.6] of [['walk', { z: 0.5 }, null], ['jog', { z: 1 }, config.speed.jog], ['sprint', { z: -1, sprint: true }, config.speed.sprint, 1.3]]) {
      const c = settled();
      let last = 0, jump = 0;
      run(c, seconds, intent, () => { jump = Math.max(jump, Math.abs(c.horizontalSpeed - last)); last = c.horizontalSpeed; });
      const close = speed === null ? c.horizontalSpeed < config.speed.walk * 1.05 : Math.abs(c.horizontalSpeed - speed) < speed * 0.12;
      check(`${name} reached`, close && c.state === name, `${c.horizontalSpeed.toFixed(2)} m/s, ${c.state}`);
      check(`${name} accelerates smoothly`, jump < 0.26, `largest step ${jump.toFixed(3)} m/s`);
    }
  }
  { // A held sprint builds to full speed, then a turn or letting go spends it.
    const start = clearLane();
    const flat = { x: Math.sin(start.yaw), z: Math.cos(start.yaw), sprint: true };
    const c = settled(start.x, start.z);
    c.yaw = start.yaw;
    let last = 0, jump = 0, reached = 0, time = 0;
    run(c, 4, flat, () => {
      time += DT;
      jump = Math.max(jump, Math.abs(c.horizontalSpeed - last));
      last = c.horizontalSpeed;
      if (!reached && last > config.speed.charge * 0.95) reached = time;
    });
    check('full speed reached', reached > 1.5 && reached < 4, `${last.toFixed(2)} m/s, 95% after ${reached.toFixed(1)} s`);
    check('full speed builds smoothly', jump < 0.26, `largest step ${jump.toFixed(3)} m/s`);
    const from = c.position.clone();
    let steps = 0;
    run(c, 3, {}, () => { if (c.horizontalSpeed > 0) steps++; });
    check('full speed coasts to a stop', c.horizontalSpeed === 0 && steps * DT < 2.4, `${(steps * DT).toFixed(2)} s, ${c.position.distanceTo(from).toFixed(2)} m`);
  }
  { // Flat out into every trunk from every side: never through, never flung.
    let closest = 9, highest = 0;
    for (const [i, tree] of layout.trees.entries()) {
      const a = i * 2.4;
      const c = spawn(tree.x - Math.sin(a) * 3, tree.z - Math.cos(a) * 3, tree.y + 1.5);
      c.yaw = a;
      run(c, 0.8, {});
      c.velocity.set(Math.sin(a) * config.speed.bolt, 0, Math.cos(a) * config.speed.bolt);
      const offset = ((i % 7) - 3) * 0.03;
      run(c, 0.7, { x: Math.sin(a + offset), z: Math.cos(a + offset), sprint: true }, () => {
        const gap = Math.hypot(c.position.x - tree.x, c.position.z - tree.z) - 0.3 * tree.scale;
        closest = Math.min(closest, gap);
        highest = Math.max(highest, c.position.y - tree.y);
      });
    }
    check('trunks are solid at top speed', closest > 0.05, `nearest the bark ${closest.toFixed(2)} m, highest ${highest.toFixed(1)} m`);
  }
  { // Momentum: sprinting stops over a distance, not at once.
    const c = run(settled(), 1.5, { z: 1, sprint: true });
    const from = c.position.clone();
    let steps = 0;
    run(c, 2, {}, () => { if (c.horizontalSpeed > 0) steps++; });
    check('sprint coasts to a stop', c.horizontalSpeed === 0 && steps * DT > 0.4 && steps * DT < 2.2, `${(steps * DT).toFixed(2)} s, ${c.position.distanceTo(from).toFixed(2)} m`);
  }
  { // Variable jump.
    const height = (hold) => {
      const c = settled();
      const base = c.position.y;
      let peak = 0, air = 0;
      run(c, 1.6, (i) => ({ ...still, jumpPressed: i === 0, jumpHeld: i * DT < hold }), () => { peak = Math.max(peak, c.position.y - base); if (!c.grounded) air += DT; });
      return { peak, air, landed: c.grounded };
    };
    const tap = height(0.05), full = height(1);
    check('full jump height', Math.abs(full.peak - config.jump.height) < 0.12 && full.landed, `${full.peak.toFixed(2)} m, ${full.air.toFixed(2)} s in the air`);
    check('tap is a short hop', tap.peak < full.peak * 0.55 && tap.peak > 0.25, `${tap.peak.toFixed(2)} m`);
  }
  { // Momentum carries through a running jump.
    const c = run(settled(0, 0), 1.4, { z: 1, sprint: true });
    const before = c.horizontalSpeed;
    let least = 99;
    run(c, 0.6, (i) => ({ ...still, z: 1, sprint: true, jumpPressed: i === 0, jumpHeld: true }), () => { if (!c.grounded) least = Math.min(least, c.horizontalSpeed); });
    check('running jump keeps speed', least > before * 0.93, `${before.toFixed(2)} to ${least.toFixed(2)} m/s`);
  }
  { // Ramps: 15, 28 and 40 degrees can be climbed, 60 cannot.
    for (const [x, degrees, climbs] of [[7, 15, true], [10, 28, true], [13, 40, true], [16, 60, false]]) {
      const c = settled(x, 6.2);
      const start = c.position.y;
      let top = -9, wobble = 0, lastY = null, lastRise = null;
      run(c, 9, { z: -0.8 }, () => {
        if (c.position.z < 3.4 && c.position.z > 1 && c.grounded) {
          const rise = lastY === null ? null : c.position.y - lastY;
          if (rise !== null && lastRise !== null) wobble = Math.max(wobble, Math.abs(rise - lastRise));
          lastRise = rise; lastY = c.position.y;
        }
        top = Math.max(top, c.position.y - start);
      });
      const needed = Math.sin((degrees * Math.PI) / 180) * 3;
      check(`${degrees} degree ramp ${climbs ? 'climbed' : 'refused'}`, climbs === top > needed, `rose ${top.toFixed(2)} m`);
      if (climbs) check(`${degrees} degree ramp is smooth`, wobble < 0.006, `height wobble ${(wobble * 1000).toFixed(1)} mm`);
    }
  }
  { // Standing on a slope must not creep.
    const c = settled(13, 2.2);
    const from = c.position.clone();
    run(c, 3, {});
    check('no sliding on a 40 degree slope', c.grounded && c.position.distanceTo(from) < 1e-3, `${(c.position.distanceTo(from) * 1000).toFixed(2)} mm`);
  }
  { // Pressing square into a wall must block without jitter.
    const c = settled(13.9, -1);
    run(c, 2, { z: -1, sprint: true });
    let shake = 0;
    const last = c.position.clone();
    run(c, 1, { z: -1, sprint: true }, () => { shake = Math.max(shake, c.position.distanceTo(last)); last.copy(c.position); });
    check('wall blocks the nose', c.position.z > -4.15 + 0.33, `centre ${(c.position.z + 4.15).toFixed(2)} m away`);
    check('no jitter against a wall', shake < 0.002, `${(shake * 1000).toFixed(2)} mm per step`);
  }
  { // Sprinting at every nearby trunk: slide past or stop, never pass through.
    let closest = 9;
    for (const tree of layout.trees.filter((t) => Math.hypot(t.x, t.z) < 25)) {
      const c = settled(tree.x + 0.05, tree.z + 3, tree.y + 3);
      run(c, 1.2, { z: -1, sprint: true }, () => {
        closest = Math.min(closest, Math.hypot(c.position.x - tree.x, c.position.z - tree.z) / tree.scale);
      });
    }
    check('trunks are solid', closest > 0.3, `closest ${closest.toFixed(2)} m from the middle`);
  }
  // ---- climbing ----
  const trunks = limbs.filter((limb) => limb.data.kind === 'trunk');
  const bark = new Vector3(), out = new Vector3();
  /** Stands beside a trunk, on the side given, facing it. */
  const beside = (trunk, side, gap = 0.45) => {
    const { centre, radius } = trunk.samples[2];
    const c = settled(centre.x + Math.sin(side) * (radius + gap), centre.z + Math.cos(side) * (radius + gap), centre.y + 1);
    c.yaw = side + Math.PI;
    // Reaching on under a branch came later, and check-under.mjs covers it. Here trunks are climbed as they were approved.
    c.under.fromTrunk = () => false;
    c.step(still, DT);
    return c;
  };
  /** Sticks as the camera behind the climber sees them. */
  const on = (c, stickX, stickY, more = {}) => {
    const viewYaw = c.yaw;
    return { ...still, stickX, stickY, viewYaw, x: Math.sin(viewYaw) * stickY - Math.cos(viewYaw) * stickX, z: Math.cos(viewYaw) * stickY + Math.sin(viewYaw) * stickX, ...more };
  };
  const mounted = (trunk, side) => {
    const c = beside(trunk, side);
    c.step(on(c, 0, 0, { actionPressed: true }), DT);
    return run(c, 0.8, () => on(c, 0, 0));
  };
  /** Distance of the body from the bark, less what it should be. */
  const offBark = (c) => c.climber.limb.surface(c.climber.centre, bark, out) - climbingConfig.bodyHeight;
  /** Largest change of place and of angle between steps. */
  const watch = (c) => {
    const place = c.root.clone(), turned = c.attitude.clone(), seen = { step: 0, turn: 0, jolt: 0 };
    let before = null;
    return Object.assign(() => {
      const moved = c.climber.centre.clone().set(c.position.x, c.position.y, c.position.z);
      if (before) {
        const speed = moved.clone().sub(before.at);
        if (before.speed) seen.jolt = Math.max(seen.jolt, speed.distanceTo(before.speed));
        before = { at: moved, speed };
      } else before = { at: moved };
      seen.step = Math.max(seen.step, c.root.distanceTo(place));
      seen.turn = Math.max(seen.turn, c.attitude.angleTo(turned));
      place.copy(c.root); turned.copy(c.attitude);
    }, { seen });
  };
  { // The approved ground movement and trunk climbing, step for step.
    const file = new URL('./approved-moves.json', import.meta.url);
    const now = playApproved({ settled, mounted, still, trunks, DT });
    if (process.argv.includes('--record-approved')) fs.writeFileSync(file, JSON.stringify(now).replaceAll('],["', '],\n["'));
    const approved = JSON.parse(fs.readFileSync(file, 'utf8'));
    let notes = 0, first = null, states = new Set();
    for (const [scene, list] of Object.entries(approved)) list.forEach((note, i) => {
      notes++; states.add(note[0]);
      if (!first && JSON.stringify(note) !== JSON.stringify(now[scene]?.[i])) first = `${scene} at ${((i * NOTE_EVERY) / 60).toFixed(1)} s: ${note} became ${now[scene]?.[i]}`;
    });
    check('approved movement is unchanged', first === null, first ?? `${notes} moments match, ${states.size} states`);
  }
  { // Every tree, from every side: on, up to the top, and never off the bark.
    let failed = 0, off = 0, step = 0, turn = 0, jolt = 0, tops = [];
    for (const trunk of trunks) for (let side = 0; side < 6; side++) {
      const c = beside(trunk, side * 1.05);
      if (!c.canClimb) { failed++; continue; }
      const look = watch(c);
      c.step(on(c, 0, 0, { actionPressed: true }), DT);
      run(c, 0.8, () => on(c, 0, 0), look);
      if (c.state !== 'cling') { failed++; continue; }
      run(c, 9, () => on(c, 0, 1, { sprint: true }), () => { look(); off = Math.max(off, Math.abs(offBark(c))); });
      tops.push(c.climber.along / trunk.climbEnd);
      step = Math.max(step, look.seen.step); turn = Math.max(turn, look.seen.turn); jolt = Math.max(jolt, look.seen.jolt);
    }
    check('climbs on from every side', failed === 0, `${failed} of 18 failed`);
    check('climbing stays on the bark', off < 0.012, `off by ${(off * 1000).toFixed(1)} mm`);
    check('climbing never snaps', step < 0.06 && turn < 0.12 && jolt < 0.02, `largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees, jolt ${jolt.toFixed(3)} m`);
    check('open sides reach the top', tops.filter((t) => t > 0.98).length >= 9, `${tops.filter((t) => t > 0.98).length} of ${tops.length}, others stop under a branch`);
  }
  { // Resting means perfectly still.
    const c = mounted(trunks[0], 1), from = c.climber.centre.clone();
    run(c, 10, () => on(c, 0, 0));
    check('rests without slipping', c.state === 'cling' && c.climber.centre.distanceTo(from) < 1e-6, `${c.climber.centre.distanceTo(from).toExponential(1)} m in 10 s`);
  }
  { // Speeds, all the way round, and diagonals.
    const c = mounted(trunks[2], 2);
    const start = c.position.y;
    run(c, 2.5, () => on(c, 0, 1));
    check('climbs up at a steady pace', Math.abs(c.climber.forwardSpeed - climbingConfig.speed.climb.up) < 0.02, `${c.climber.forwardSpeed.toFixed(2)} m/s, rose ${(c.position.y - start).toFixed(2)} m`);
    const height = c.position.y;
    let round = 0, last = c.yaw;
    run(c, 12, () => on(c, 1, 0), () => { round += Math.atan2(Math.sin(c.yaw - last), Math.cos(c.yaw - last)); last = c.yaw; });
    check('goes all the way round', Math.abs(round) > 2 * Math.PI && Math.abs(c.position.y - height) < 0.05, `${((Math.abs(round) * 180) / Math.PI).toFixed(0)} degrees, height changed ${((c.position.y - height) * 100).toFixed(1)} cm`);
    const yaw = c.yaw, y = c.position.y;
    run(c, 1, () => on(c, -0.7, 0.7));
    check('climbs diagonally', c.position.y > y + 0.2 && Math.abs(Math.sin(c.yaw - yaw)) > 0.2, `up ${(c.position.y - y).toFixed(2)} m, round ${((Math.abs(c.yaw - yaw) * 180) / Math.PI).toFixed(0)} degrees`);
  }
  { // Backing down steps off onto the ground.
    const c = mounted(trunks[1], 4);
    run(c, 1.5, () => on(c, 0, 1));
    const look = watch(c);
    let through = 9;
    run(c, 6, () => (c.climber.active ? on(c, 0, -1) : still), () => { look(); through = Math.min(through, c.position.y - physics.floorBelow(c.position.x, c.position.y + 0.4, c.position.z, 9)); });
    check('backs down and steps off', c.grounded && c.state === 'idle' && through > -0.02, `${c.state}, lowest ${(through * 100).toFixed(1)} cm`);
    check('stepping off is smooth', look.seen.step < 0.06 && look.seen.turn < 0.12 && look.seen.jolt < 0.02, `step ${look.seen.step.toFixed(3)} m, turn ${((look.seen.turn * 180) / Math.PI).toFixed(1)} degrees, jolt ${look.seen.jolt.toFixed(3)} m`);
  }
  { // Leaping off and letting go: clear of the trunk, no snap, safe landing.
    for (const [name, press] of [['leap', { jumpPressed: true }], ['drop', { actionPressed: true }]]) {
      let step = 0, turn = 0, landed = 0, tries = 0, inside = 9, far = 0;
      for (const trunk of trunks) for (let side = 0; side < 5; side++) {
        const c = mounted(trunk, side * 1.25);
        run(c, 2, () => on(c, 0, 1, { sprint: true }));
        const look = watch(c), from = c.position.clone();
        c.step(on(c, 0, 0, press), DT);
        run(c, 4, () => on(c, 0, 0), () => {
          look();
          inside = Math.min(inside, trunk.surface(c.position.clone().setY(c.position.y + climbingConfig.bodyHeight), bark, out));
        });
        tries++;
        // Coming to rest on a branch or catching the next tree is safe too.
        if (c.grounded || c.climber.active) landed++;
        far = Math.max(far, Math.hypot(c.position.x - from.x, c.position.z - from.z));
        step = Math.max(step, look.seen.step); turn = Math.max(turn, look.seen.turn);
      }
      check(`${name} lands safely`, landed === tries && inside > 0.1, `${landed} of ${tries}, up to ${far.toFixed(1)} m away, nearest the bark ${inside.toFixed(2)} m`);
      check(`${name} does not snap`, step < 0.3 && turn < 0.25, `largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees`);
    }
  }
  { // Jumping at a trunk catches it at any speed. Running into one does not.
    for (const [name, runUp, sprint] of [['standing', 0, false], ['jogging', 1.2, false], ['flat out', 3.2, true], ['top speed', 0, true]]) {
      let caught = 0, jolt = 0, near = 9;
      const reach = { standing: 1.1, jogging: 3.2, 'flat out': 20, 'top speed': 4.4 }[name];
      for (const trunk of trunks) {
        const c = beside(trunk, 1.2, name === 'flat out' ? 2.4 : name === 'top speed' ? 4.4 : reach);
        const towards = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
        const pace = name === 'top speed' ? config.speed.bolt : config.speed.charge;
        if (sprint) c.velocity.set(towards.x * pace, 0, towards.z * pace);
        else run(c, runUp, towards);
        c.step({ ...still, ...towards, sprint, jumpHeld: true, jumpPressed: true }, DT);
        run(c, 0.9, () => ({ ...still, ...towards, sprint, jumpHeld: true }), () => { near = Math.min(near, trunk.surface(c.position.clone().setY(c.position.y + climbingConfig.bodyHeight), bark, out)); });
        if (c.climber.active) caught++;
      }
      check(`catches the trunk from ${name}`, caught === trunks.length && near > 0.2, `${caught} of ${trunks.length}, body no nearer than ${near.toFixed(2)} m`);
    }
    let grabbed = 0;
    for (const trunk of trunks) for (const offset of [0, 0.1, 0.3]) {
      const c = beside(trunk, 1.2, 2);
      const yaw = c.yaw + offset;
      run(c, 2.5, { x: Math.sin(yaw), z: Math.cos(yaw), sprint: true }, () => { if (c.climber.active) grabbed++; });
    }
    check('running into a trunk never grabs it', grabbed === 0, `${grabbed} times`);
  }
  { // Far from any tree there is nothing to look through.
    let most = 0;
    for (const limb of limbs) for (const { centre } of limb.samples) most = Math.max(most, index.near(centre).length);
    check('only nearby limbs are looked at', index.near(new Vector3(20, 0, 20)).length === 0 && most < limbs.length, `at most ${most} of ${limbs.length}`);
  }
  // ---- branches ----
  const { branchConfig } = await load('/src/data/branches.ts');
  const { junctions } = index;
  const branches = junctions.map(({ branch }) => branch);
  /** World directions along a branch: out towards the tip, or in towards the trunk. */
  const along = (c, way, push = 1, more = {}) => {
    const limb = c.branch.limb;
    const { axis } = limb ? limb.at(limb.nearest(c.position), { centre: new Vector3(), axis: new Vector3(), radius: 0 }) : { axis: new Vector3() };
    const flat = Math.hypot(axis.x, axis.z) || 1;
    return { ...still, x: (way * push * axis.x) / flat, z: (way * push * axis.z) / flat, ...more };
  };
  /** Climbs to beside a branch, a turn of `side` radians round the trunk from it, then steers onto it. */
  const pulledUp = ({ trunk, branch, out: away, top }, side, look, rise = 0.1) => {
    const c = mounted(trunk, Math.atan2(away.x, away.z) + side);
    c.climber.along = trunk.nearest(top.clone().setY(top.y - rise));
    c.climber.moveBy(0, 0);
    run(c, 0.1, () => on(c, 0, 0));
    const watching = look && watch(c);
    for (let i = 0; i < 120 && !c.branch.active; i++) { c.step(on(c, side > 0 ? -1 : 1, 0), DT); watching?.(); }
    run(c, 1, still, watching);
    return Object.assign(c, { seen: watching?.seen, on: c.branch.limb === branch });
  };
  const offTop = ({ branch: { limb, centre } }) => Math.abs(limb.surface(centre, bark, out) - climbingConfig.bodyHeight);
  const smooth = ({ step, turn, jolt }) => step < 0.06 && turn < 0.14 && jolt < 0.02;
  const tell = ({ step, turn, jolt }) => `largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees, jolt ${jolt.toFixed(3)} m`;
  { // Up from both sides of every branch.
    let got = 0, tries = 0, worst = { step: 0, turn: 0, jolt: 0 };
    for (const junction of junctions) for (const side of [-1.2, 1.2]) {
      tries++;
      const c = pulledUp(junction, side, true);
      if (c.on && c.state === 'perch') got++; else console.log('      missed', junction.branch.data.name, side, c.state);
      for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], c.seen[key]);
    }
    check('pulls up onto every branch', got === tries, `${got} of ${tries}`);
    check('pulling up never snaps', smooth(worst), tell(worst));
  }
  { // Along every branch and back, then onto the trunk again.
    let tips = 0, back = 0, off = 0, fell = 0, worst = { step: 0, turn: 0, jolt: 0 }, fast = 0, tooFast = 0;
    for (const junction of junctions) for (const sprint of [false, true]) {
      const c = pulledUp(junction, 1.2), look = watch(c);
      const each = () => {
        look();
        if (!c.branch.active) return;
        if (c.branch.phase === 'hold') off = Math.max(off, offTop(c));
        const { radius } = c.branch.limb.at(c.branch.along, { centre: new Vector3(), axis: new Vector3(), radius: 0 });
        fast = Math.max(fast, c.branch.forwardSpeed);
        if (radius < 0.07) tooFast = Math.max(tooFast, c.branch.forwardSpeed);
      };
      run(c, 14, () => along(c, 1, 1, { sprint }), each);
      if (c.state === 'perch' && c.branch.along > junction.branch.climbEnd - 0.2) tips++;
      run(c, 14, () => (c.branch.active ? along(c, -1, 1, { sprint }) : still), each);
      if (c.climber.limb === junction.trunk && c.state === 'cling') back++;
      else console.log('      not back', junction.branch.data.name, c.state);
      if (c.grounded || (!c.climber.active && !c.branch.active)) fell++;
      for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], look.seen[key]);
    }
    const all = junctions.length * 2;
    check('walks and runs to every tip', tips === all, `${tips} of ${all}`);
    check('turns round and climbs back onto the trunk', back === all && fell === 0, `${back} of ${all}, ${fell} fell`);
    check('stays on top of the bark', off < 0.012, `off by ${(off * 1000).toFixed(1)} mm`);
    check('runs only where it is thick', fast > 2.8 && tooFast < 0.55, `${fast.toFixed(1)} m/s at most, ${tooFast.toFixed(2)} m/s where thin`);
    check('never snaps along a branch', worst.step < 0.075 && worst.turn < 0.14 && worst.jolt < 0.02, tell(worst));
  }
  { // Rest, crouch, crawl, and a stick held sideways.
    const c = pulledUp(junctions[0], 1.2), from = c.position.clone();
    run(c, 10, still);
    check('rests on a branch without slipping', c.state === 'perch' && c.position.distanceTo(from) < 1e-6, `${c.position.distanceTo(from).toExponential(1)} m in 10 s`);
    c.step({ ...still, crouchPressed: true }, DT);
    run(c, 0.3, still);
    const low = c.state;
    run(c, 1.5, () => along(c, 1));
    const speed = c.branch.forwardSpeed, crawling = c.state;
    c.step({ ...still, crouchPressed: true }, DT);
    run(c, 0.8, still);
    check('crouches, crawls and stands', low === 'lurk' && crawling === 'crawl' && c.state === 'perch', `crawls at ${speed.toFixed(2)} m/s`);
    const at = c.position.clone();
    run(c, 3, () => { const { x, z } = along(c, 1); return { ...still, x: z, z: -x }; });
    check('a sideways stick never walks it off', c.branch.active && c.position.distanceTo(at) < 0.01, `moved ${(c.position.distanceTo(at) * 100).toFixed(1)} cm`);
  }
  { // Holding down turns head-first, walks down and steps off facing away. A short pull does not turn it.
    let down = 0, worst = { step: 0, turn: 0, jolt: 0 }, speed = 0, returned = 0, tapped = 0;
    for (const trunk of trunks) for (let side = 0; side < 4; side++) {
      const c = mounted(trunk, 0.4 + side * 1.57);
      run(c, 1.6, () => on(c, 0, 1));
      run(c, 0.3, () => on(c, 0, -1));
      run(c, 0.1, () => on(c, 0, 0));
      if (!c.climber.headFirst) tapped++;
      const look = watch(c);
      run(c, 1.6, () => on(c, 0, -1), look);
      if (c.climber.headFirst) returned++;
      speed = Math.max(speed, c.climber.forwardSpeed);
      run(c, 6, () => (c.climber.active ? on(c, 0, -1) : still), look);
      const { centre } = trunk.samples[2];
      if (c.grounded && c.state === 'idle' && Math.sin(c.yaw) * (c.position.x - centre.x) + Math.cos(c.yaw) * (c.position.z - centre.z) > 0) down++;
      for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], look.seen[key]);
    }
    check('a short pull still backs down', tapped === trunks.length * 4, `${tapped} of ${trunks.length * 4}`);
    check('holding down goes head-first to the ground', returned === trunks.length * 4 && down === returned, `${returned} turned, ${down} walked off, ${speed.toFixed(2)} m/s`);
    check('head-first never snaps', smooth(worst), tell(worst));
    const c = mounted(trunks[0], 1);
    run(c, 2, () => on(c, 0, 1));
    run(c, 1.6, () => on(c, 0, -1));
    const over = c.climber.headFirst;
    run(c, 1.6, () => on(c, 0, 1));
    check('pushing up turns it upright again', over && !c.climber.headFirst && c.state === 'climb', c.state);
  }
  { // Jumps between branches: helped when nearly right, untouched otherwise, never a snap.
    const { aimAtBranch } = await load('/src/character/branchAim.ts');
    let reachable = 0, made = 0, bent = 0, lost = 0, tries = 0, step = 0, turn = 0, links = new Set(), missed = [];
    for (const junction of junctions) {
      const start = pulledUp(junction, 1.2);
      for (let place = 0; place < 6; place++) {
        for (let a = 0; a < 24; a++) {
          const yaw = (a / 24) * Math.PI * 2;
          const c = start, walker = c.branch;
          const c2 = spawn();
          c2.branch.enter(junction.branch);
          c2.branch.phase = 'hold';
          c2.branch.along = MathUtils.lerp(walker.nearEnd(1), walker.tipEnd(1), place / 5);
          c2.branch.facing = 1;
          c2.branch.poseAt(c2.branch.along, 1, c2.branch);
          c2.grounded = false;
          c2.step(still, DT);
          const push = { ...still, x: Math.sin(yaw), z: Math.cos(yaw) };
          const aim = aimAtBranch(physics, index, junction.branch, c2.position, yaw, 3.1, true);
          const look = watch(c2);
          c2.step({ ...push, jumpPressed: true, jumpHeld: true }, DT);
          let landed = null;
          // High branches lead to long glides, so it gets time to come down and a moment to settle.
          for (let i = 0, after = 0; i < 20 * 60 && after < 30; i++) {
            c2.step(landed ? still : push, DT);
            look();
            if (landed) after++;
            // Hanging safely on a vine it flew into counts too.
            if (!landed && (c2.onTree && c2.branch.phase !== 'windUp' || c2.grounded || c2.swinger.active)) landed = c2.branch.limb?.data.name ?? c2.climber.limb?.data.name ?? 'ground';
          }
          tries++;
          step = Math.max(step, look.seen.step); turn = Math.max(turn, look.seen.turn);
          if (!landed) lost++;
          if (!aim) continue;
          reachable++;
          bent = Math.max(bent, Math.abs(Math.atan2(Math.sin(Math.atan2(aim.x, aim.z) - yaw), Math.cos(Math.atan2(aim.x, aim.z) - yaw))));
          if (branches.some((b) => b !== junction.branch && b.data.name === landed)) { made++; links.add(`${junction.branch.data.name} > ${landed}`); } else missed.push(`${junction.branch.data.name} > ${landed}`);
        }
      }
    }
    check('helped jumps land on a branch', reachable > 20 && made / reachable > 0.97, `${made} of ${reachable}, linking ${links.size} pairs${missed.length ? `, missed ${missed}` : ''}`);
    check('help only bends a jump slightly', bent <= branchConfig.aim.angle + 1e-6, `at most ${((bent * 180) / Math.PI).toFixed(0)} degrees`);
    check('every jump ends safely', lost === 0, `${tries} jumps, ${lost} never came down`);
    check('jumping and landing never snap', step < 0.3 && turn < 0.3, `largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees`);
  }
  { // Dropping off comes down clear of the branch.
    let down = 0, step = 0, turn = 0;
    for (const junction of junctions) {
      const c = pulledUp(junction, 1.2);
      run(c, 1, () => along(c, 1));
      run(c, 0.4, still);
      const look = watch(c), height = c.position.y;
      c.step({ ...still, actionPressed: true }, DT);
      run(c, 2.5, still, look);
      if ((c.grounded || c.onTree) && c.position.y < height - 0.5) down++;
      step = Math.max(step, look.seen.step); turn = Math.max(turn, look.seen.turn);
    }
    check('drops off a branch and lands', down === junctions.length && step < 0.3 && turn < 0.25, `${down} of ${junctions.length}, largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees`);
  }
  { // Eight minutes of frantic play up in the branches.
    let seed = 23;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let c = pulledUp(junctions[0], 1.2), intent = still, press = {}, step = 0, turn = 0, inside = 9, bad = 0, aloft = 0;
    const last = c.root.clone(), turned = c.attitude.clone(), seen = new Set();
    for (let i = 0; i < 480 * 60; i++) {
      if (c.grounded && i % 60 === 0) { c = pulledUp(junctions[Math.floor(random() * junctions.length)], random() < 0.5 ? 1.2 : -1.2); last.copy(c.root); turned.copy(c.attitude); }
      press = {};
      if (i % 25 === 0) {
        const a = random() * Math.PI * 2, push = random() < 0.15 ? 0 : 0.3 + random() * 0.7;
        intent = { ...still, x: Math.sin(a) * push, z: Math.cos(a) * push, stickX: random() * 2 - 1, stickY: random() * 2 - 1, viewYaw: c.yaw, sprint: random() < 0.4, jumpHeld: random() < 0.5 };
        press = { jumpPressed: random() < 0.1, actionPressed: random() < 0.04, crouchPressed: random() < 0.1 };
      }
      c.step({ ...intent, ...press }, DT);
      step = Math.max(step, c.root.distanceTo(last)); last.copy(c.root);
      const swung = c.attitude.angleTo(turned);
      turn = Math.max(turn, swung);
      turned.copy(c.attitude);
      seen.add(c.state);
      if (c.branch.active) aloft++;
      const middle = c.position.clone().setY(c.position.y + climbingConfig.bodyHeight);
      for (const limb of limbs) inside = Math.min(inside, limb.gap(middle));
      if (!Number.isFinite(c.position.x + c.attitude.w) || c.position.y < -3) bad++;
    }
    check('random branch play: never inside a limb', bad === 0 && inside > 0.05, `middle never nearer than ${inside.toFixed(2)} m, ${((aloft / 28800) * 100).toFixed(0)}% of the time on a branch`);
    check('random branch play: no snapping', step < 0.42 && turn < 0.35, `largest step ${step.toFixed(3)} m, turn ${((turn * 180) / Math.PI).toFixed(1)} degrees`);
    check('random branch play: every state seen', ['pullUp', 'perch', 'balance', 'walk', 'lurk', 'crawl', 'turn', 'land', 'crouch', 'dismount'].every((x) => seen.has(x)), `${seen.size} states`);
  }
  { // Three minutes of frantic climbing: never through the bark, never lost.
    let seed = 5;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let c = mounted(trunks[0], 0), intent = [0, 0, {}], off = 0, step = 0, bad = 0, inside = 9, climbed = 0;
    const last = c.root.clone(), seen = new Set();
    for (let i = 0; i < 180 * 60; i++) {
      if (!c.climber.active && c.grounded && i % 90 === 0) { c = mounted(trunks[Math.floor(random() * 3)], random() * 6.28); last.copy(c.root); }
      if (i % 25 === 0) intent = [random() * 2 - 1, random() * 2.4 - 1, { sprint: random() < 0.5, jumpHeld: random() < 0.5 }];
      const press = i % 25 === 0 ? { jumpPressed: random() < 0.06, actionPressed: random() < 0.04 } : {};
      c.step(on(c, intent[0], intent[1], { ...intent[2], ...press }), DT);
      step = Math.max(step, c.root.distanceTo(last)); last.copy(c.root); seen.add(c.state);
      if (c.climber.phase === 'hold') { off = Math.max(off, Math.abs(offBark(c))); climbed++; }
      for (const trunk of trunks) inside = Math.min(inside, trunk.surface(c.position.clone().setY(c.position.y + climbingConfig.bodyHeight), bark, out));
      if (!Number.isFinite(c.position.x + c.attitude.w) || c.position.y < -3) bad++;
    }
    check('random climbing: stays on the bark', bad === 0 && off < 0.012 && inside > 0.05, `off by ${(off * 1000).toFixed(1)} mm, never nearer than ${inside.toFixed(2)} m`);
    check('random climbing: no teleporting', step < 0.42, `largest step ${step.toFixed(3)} m`);
    check('random climbing: every state seen', ['grab', 'climb', 'cling', 'dismount', 'crouch', 'fall'].every((s) => seen.has(s)), `${((climbed / 10800) * 100).toFixed(0)}% of the time on a tree`);
  }
  { // Three minutes of frantic random play: never fall through or teleport.
    let seed = 11;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const c = settled();
    let intent = still, lowest = 9, leap = 0, flips = 0, lastState = c.state, bad = false;
    const last = c.position.clone();
    const states = new Set();
    for (let i = 0; i < 180 * 60; i++) {
      if (i % 20 === 0) {
        const a = random() * Math.PI * 2, push = random() < 0.12 ? 0 : 0.3 + random() * 0.7;
        intent = { ...still, stickY: random() * 2 - 1, stickX: random() * 2 - 1, x: Math.sin(a) * push, z: Math.cos(a) * push, sprint: random() < 0.6, jumpHeld: random() < 0.5 };
      }
      c.step({ ...intent, jumpPressed: i % 20 === 0 && intent.jumpHeld }, DT);
      const floor = physics.heightBelow(c.position.x, c.position.y + 0.4, c.position.z, 50);
      lowest = Math.min(lowest, floor === null ? -9 : c.position.y - floor);
      leap = Math.max(leap, c.position.distanceTo(last));
      if (c.state !== lastState) flips++;
      if (!Number.isFinite(c.position.x + c.position.y + c.yaw)) bad = true;
      lastState = c.state; last.copy(c.position); states.add(c.state);
    }
    check('random play: never through the ground', !bad && lowest > -0.12, `lowest ${(lowest * 100).toFixed(1)} cm`);
    check('random play: no teleporting', leap < 0.42, `largest step ${leap.toFixed(3)} m`);
    check('random play: every state seen', states.size >= 8, `${states.size} states, ${flips} changes`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} failed` : '\nAll movement checks passed');
process.exit(failures ? 1 : 0);
