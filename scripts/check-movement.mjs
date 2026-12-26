/**
 * Drives the real movement code through set pieces without a browser and fails
 * if the feel or stability numbers drift. Run with: npm run check:movement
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
  const { MathUtils, Vector3 } = await load('three');
  const { createLayout } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { movementConfig: config } = await load('/src/data/movement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { climbingConfig } = await load('/src/data/climbing.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const index = new LimbIndex(limbs);
  const physics = await PhysicsWorld.create(layout, limbs);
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
      c.velocity.set(Math.sin(a) * 8.6, 0, Math.cos(a) * 8.6);
      const offset = ((i % 7) - 3) * 0.03;
      run(c, 0.7, { x: Math.sin(a + offset), z: Math.cos(a + offset), sprint: true }, () => {
        const gap = Math.hypot(c.position.x - tree.x, c.position.z - tree.z) - 0.3 * tree.scale;
        closest = Math.min(closest, gap);
        highest = Math.max(highest, c.position.y - tree.y);
      });
    }
    check('trunks are solid at full speed', closest > 0.05, `nearest the bark ${closest.toFixed(2)} m, highest ${highest.toFixed(1)} m`);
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
    for (const tree of createLayout().trees.filter((t) => Math.hypot(t.x, t.z) < 25)) {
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
        run(c, 2.2, () => on(c, 0, 0), () => {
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
    for (const [name, runUp, sprint] of [['standing', 0, false], ['jogging', 1.2, false], ['flat out', 3.2, true]]) {
      let caught = 0, jolt = 0, near = 9;
      const reach = { standing: 1.1, jogging: 3.2, 'flat out': 20 }[name];
      for (const trunk of trunks) {
        const c = beside(trunk, 1.2, name === 'flat out' ? 2.4 : reach);
        const towards = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
        if (sprint) c.velocity.set(towards.x * 8.6, 0, towards.z * 8.6);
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
