/**
 * Checks gliding and vine swinging without a browser: that the physics holds, that
 * nothing jumps, and that each challenge in the glade can be done with ordinary inputs.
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

try {
  const { Quaternion, Vector3 } = await load('three');
  const { createLayout } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { createVines } = await load('/src/world/vine.ts');
  const { swingingConfig } = await load('/src/data/swinging.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  /** Nothing in it at all, for measuring flight on its own. */
  const sky = { castSphere: () => null, heightBelow: () => -900, floorBelow: () => -900, overlap: () => 0, overlapBeside: () => 0, roomBeside: (a, b, c, d, e) => e };
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const degrees = (a) => ((a * 180) / Math.PI).toFixed(1);
  const vines = createVines(layout.vines, limbs);
  const make = (x, y, z) => new CharacterMovement(physics, new Vector3(x, y, z), index, vines);
  const flying = (vx, vy, vz) => {
    const c = new CharacterMovement(sky, new Vector3(0, 400, 0));
    c.velocity.set(vx, vy, vz);
    c.yaw = Math.atan2(vx, vz);
    return c;
  };
  /** Stick pushed relative to where the camera, straight behind, is looking. */
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const run = (c, seconds, intent, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      c.step(typeof intent === 'function' ? intent(i) : intent, DT);
      each?.(i);
    }
    return c;
  };
  /** Largest step in place, velocity and turn since the last look. */
  const watch = (c) => {
    const place = c.root.clone(), velocity = c.velocity.clone(), turn = c.attitude.clone();
    const seen = { step: 0, kick: 0, turn: 0 };
    return Object.assign((counts = true) => {
      seen.step = Math.max(seen.step, c.root.distanceTo(place));
      seen.turn = Math.max(seen.turn, c.attitude.angleTo(turn));
      if (counts) seen.kick = Math.max(seen.kick, c.velocity.distanceTo(velocity));
      place.copy(c.root); velocity.copy(c.velocity); turn.copy(c.attitude);
    }, { seen });
  };

  { // Straight glides settle, lose height all the way, and answer to the stick.
    const settle = (y, more) => {
      const c = flying(0, 0, 5);
      run(c, 14, () => stick(c.yaw, 0, y, more));
      return { speed: c.velocity.length(), ratio: c.horizontalSpeed / -c.velocity.y, down: -c.velocity.y, c };
    };
    const [rest, forward, back, dive] = [settle(0), settle(1), settle(-1), settle(0, { crouchHeld: true })];
    const tell = (g) => `${g.speed.toFixed(1)} m/s, ${g.ratio.toFixed(1)} forward for 1 down`;
    check('glides open by themselves', rest.c.glider.active && rest.c.state === 'glide', rest.c.state);
    check('letting go glides gently', rest.ratio > 3 && rest.ratio < 4.5 && rest.down < 1.6, `${tell(rest)}, sinking ${rest.down.toFixed(1)} m/s`);
    check('pushing forward goes faster and further', forward.speed > rest.speed + 0.8 && forward.ratio > rest.ratio && forward.ratio < 6.5, tell(forward));
    check('pulling back is slow and sinks more', back.ratio < rest.ratio && back.down > 0, tell(back));
    check('a dive is much faster', dive.speed > rest.speed * 1.8 && dive.speed < 17.1, tell(dive));
  }
  { // Nothing is free: height plus speed only ever goes down, whatever the player does.
    let seed = 23, gained = 0, kick = 0, turn = 0, highest = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let flight = 0; flight < 30; flight++) {
      const c = flying(0, 0, 6);
      run(c, 1.5, () => stick(c.yaw, 0, 0));
      let energy = Infinity, now = [0, 0, false];
      const look = watch(c);
      run(c, 14, (i) => {
        if (i % 25 === 0) now = [random() * 2 - 1, random() * 2 - 1, random() < 0.3];
        return stick(c.yaw, now[0], now[1], { crouchHeld: now[2] });
      }, () => {
        const total = c.velocity.lengthSq() / 2 + 9.81 * c.position.y;
        gained = Math.max(gained, total - energy);
        energy = total;
        look();
        highest = Math.max(highest, c.velocity.length());
      });
      kick = Math.max(kick, look.seen.kick); turn = Math.max(turn, look.seen.turn);
    }
    // One step's rounding, against about 100 J per kg in play.
    check('flight never gains energy', gained < 0.03, `most in one step ${gained.toFixed(4)} J per kg, top speed ${highest.toFixed(1)} m/s`);
    check('flight never jerks', kick < 0.95 && turn < 0.12, `at most ${(kick / DT / 9.81).toFixed(1)} g, ${degrees(turn)} degrees a step`);
  }
  { // Diving then pulling up climbs, and pays for it with speed.
    const c = flying(0, 0, 6);
    run(c, 1, () => stick(0, 0, 0));
    const start = c.position.y;
    run(c, 1.6, () => stick(0, 0, 0, { crouchHeld: true }));
    const fast = c.velocity.length(), low = c.position.y;
    let bottom = c.position.y, top = 0, slowest = 99;
    run(c, 3, () => stick(0, 0, -1), () => { bottom = Math.min(bottom, c.position.y); top = Math.max(top, c.position.y - bottom); slowest = Math.min(slowest, c.velocity.length()); });
    check('pulling out of a dive climbs, for speed', top > 0.4 && top < start - bottom && slowest < fast * 0.5, `dived ${(start - low).toFixed(1)} m to ${fast.toFixed(1)} m/s, levelled out ${(low - bottom).toFixed(1)} m lower, climbed back ${top.toFixed(1)} m, slowed to ${slowest.toFixed(1)} m/s`);
  }
  { // Steering banks the way it is pushed, evenly, and without the tail it turns less.
    const turned = (x) => { const c = flying(0, 0, 6); run(c, 1.5, stick(0, 0, 0)); let yaw = 0, last = c.yaw; run(c, 1.5, () => stick(c.yaw, x, 0), () => { yaw += Math.atan2(Math.sin(c.yaw - last), Math.cos(c.yaw - last)); last = c.yaw; }); return [yaw, c.glider.bank]; };
    const [right, bankRight] = turned(1), [left, bankLeft] = turned(-1);
    check('steers both ways alike', right < -0.8 && Math.abs(right + left) < 0.02 && bankRight > 0.5 && bankLeft < -0.5, `${degrees(right)} and ${degrees(left)} degrees in 1.5 s, banked ${degrees(bankRight)}`);
  }

  const hang = (vine, down, angle, length = null) => {
    const c = make(0, 3, 0), rope = length ?? down;
    const from = vine.anchor.clone().add(new Vector3(0, -Math.cos(angle) * rope, Math.sin(angle) * rope));
    c.swinger.catch(vine, from, new Vector3(), new Quaternion(), 0);
    return c;
  };
  { // The vine is a true pendulum: right period, steady length, no drift.
    const c = hang(vines[1], 5, 0.12);
    let last = c.swinger.centre.z - vines[1].anchor.z, first = 0, crossings = 0, end = 0, time = 0, wander = 0;
    run(c, 30, still, () => {
      time += DT;
      const z = c.swinger.centre.z - vines[1].anchor.z;
      if (last > 0 !== z > 0) { crossings++; if (crossings === 1) first = time; end = time; }
      last = z;
      wander = Math.max(wander, Math.abs(c.swinger.centre.distanceTo(vines[1].anchor) - 5));
    });
    const period = (2 * (end - first)) / (crossings - 1), true_ = 2 * Math.PI * Math.sqrt(5 / swingingConfig.gravity);
    check('swings at the right period', Math.abs(period / true_ - 1) < 0.02, `${period.toFixed(2)} s, a real pendulum takes ${true_.toFixed(2)} s`);
    check('rope length stays put', wander < 0.002, `off by ${(wander * 1000).toFixed(2)} mm in 30 s`);
  }
  { // Left alone it slowly dies down. Pumping builds it up, to a limit.
    const c = hang(vines[1], 5, 0.7), angle = () => Math.acos((vines[1].anchor.y - c.swinger.centre.y) / 5);
    let top = 0;
    run(c, 25, still);
    run(c, 6, still, () => { top = Math.max(top, angle()); });
    let pumped = 0;
    run(c, 25, () => stick(0, 0, c.velocity.z >= 0 ? 1 : -1), () => { pumped = Math.max(pumped, angle()); });
    check('swings die down slowly', top > 0.1 && top < 0.55, `${degrees(0.7)} to ${degrees(top)} degrees in 30 s`);
    check('pumping builds a swing, to a limit', pumped > 0.9 && pumped < 1.45, `up to ${degrees(pumped)} degrees`);
  }
  { // Climbing the vine stops at both ends and speeds the swing up as it shortens.
    const c = hang(vines[1], 7, 0.5);
    run(c, 0.2, still);
    const look = watch(c);
    run(c, 12, { ...still, actionHeld: true }, look);
    const short = c.swinger.rope;
    run(c, 14, { ...still, crouchHeld: true }, look);
    const long = c.swinger.rope;
    check('climbs up and slides down a vine', short < 1.7 && long > vines[1].length - 0.2 && long < vines[1].length + 0.4, `body hangs ${short.toFixed(2)} to ${long.toFixed(2)} m down a ${vines[1].length} m vine`);
    check('changing length never jerks', look.seen.step < 0.2 && look.seen.kick < 0.5, `largest step ${look.seen.step.toFixed(3)} m, ${look.seen.kick.toFixed(2)} m/s`);
  }
  { // Catching and letting go keep the speed. Hard, fast and off-centre catches included.
    let caught = 0, tries = 0, worst = { step: 0, kick: 0, turn: 0 }, kept = 1, lost = 0, above = -99;
    for (const speed of [2, 5, 8, 11, 16]) for (const off of [-0.5, 0, 0.5]) for (const rise of [-5, 0, 3]) for (const a of [0, 2, 4]) {
      const c = new CharacterMovement(physics, new Vector3(0, 3, 0), index, createVines(layout.vines, limbs));
      const vine = c.swinger.vines[1];
      const heading = new Vector3(Math.sin(a), 0, Math.cos(a)), side = new Vector3(heading.z, 0, -heading.x);
      c.position.copy(vine.anchor).addScaledVector(heading, -speed * 0.25).addScaledVector(side, off);
      c.position.y -= 5 + rise * 0.25;
      c.velocity.copy(heading).multiplyScalar(speed).setY(rise);
      c.yaw = a;
      c.root.copy(c.position);
      c.attitude.setFromAxisAngle(new Vector3(0, 1, 0), a);
      const look = watch(c);
      tries++;
      let before = 0;
      for (let i = 0; i < 90; i++) {
        if (!c.swinger.active) before = c.horizontalSpeed;
        c.step(still, DT);
        look();
        if (c.swinger.active) break;
      }
      if (!c.swinger.active) continue;
      caught++;
      run(c, 0.35, still, look);
      if (speed <= 11) kept = Math.min(kept, c.velocity.length() / Math.max(before, 0.1));
      const leaving = c.velocity.clone();
      c.step({ ...still, jumpPressed: true }, DT);
      lost = Math.max(lost, c.velocity.distanceTo(leaving));
      run(c, 0.5, still, look);
      // A quicker body moves further in a step, so above 11 m/s the limits grow with it.
      for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], look.seen[key] / Math.max(speed / 11, 1));
    }
    // Straight from a running jump at top speed: a high swing, but never over the top, which would be about 5 m.
    for (const up of [0, 5.8]) for (const [i, vine] of createVines(layout.vines, limbs).entries()) {
      const c = new CharacterMovement(physics, new Vector3(0, 3, 0), index, createVines(layout.vines, limbs));
      c.position.copy(vine.anchor).add(new Vector3(0, -Math.min(5, vine.length - 1), -3.2));
      c.velocity.set(0, up, 16);
      c.yaw = 0;
      c.root.copy(c.position);
      run(c, 4, { ...still, z: 1 }, () => { if (c.swinger.vine === c.swinger.vines[i]) above = Math.max(above, c.position.y - vine.anchor.y); });
    }
    check('a catch at top speed never goes over the top', above > -20 && above < 2, `at most ${above.toFixed(1)} m above it`);
    check('catches the vine', caught === tries, `${caught} of ${tries}`);
    check('catching and letting go never snap', worst.step < 0.3 && worst.turn < 0.2 && worst.kick < 1.5, `largest step ${worst.step.toFixed(3)} m, turn ${degrees(worst.turn)} degrees, change ${worst.kick.toFixed(2)} m/s`);
    check('letting go keeps all the speed', lost < 0.35, `changed by ${lost.toFixed(2)} m/s, which is one step of gravity`);
  }

  // ------------------------------------------------------------ the course, played with inputs only

  const trunkOf = (name) => limbs.find((limb) => limb.data.name === name);
  const branchOf = (name) => index.junctions.find(({ branch }) => branch.data.name === name);
  /** Walks to a trunk, climbs it and steers onto a branch, all from the ground. */
  const climbTo = (name, log) => {
    const { trunk, out, top } = branchOf(name);
    const foot = trunk.samples[2].centre;
    const c = make(foot.x - out.x * 1.6, 3, foot.z - out.z * 1.6);
    run(c, 1.5, still);
    const facing = () => Math.atan2(foot.x - c.position.x, foot.z - c.position.z);
    for (let i = 0; i < 240 && !c.canClimb; i++) c.step(stick(facing(), 0, 0.7), DT);
    c.step({ ...stick(facing(), 0, 0), actionPressed: true }, DT);
    run(c, 0.8, still);
    for (let i = 0; i < 60 * 25 && c.climber.active && c.position.y < top.y - 0.2; i++) { c.step(stick(c.yaw, 0, 1, { sprint: true }), DT); log?.(c); }
    for (let i = 0; i < 60 * 9 && !c.branch.active; i++) { c.step(stick(c.yaw, 0.9, 0), DT); log?.(c); }
    run(c, 1.2, still, () => log?.(c));
    return c;
  };
  /** Runs out along a branch, jumps near the end, then plays by `plan` until it is held or down. */
  const goFrom = (c, plan, log) => {
    const { branch } = branchOf(c.branch.limb.data.name);
    const out = branch.samples.at(-1).axis, yaw = Math.atan2(out.x, out.z);
    for (let i = 0; i < 60 * 6 && c.branch.active; i++) {
      c.step(stick(yaw, 0, 1, { sprint: true, jumpPressed: c.branch.along > branch.length * 0.66 && c.branch.facing > 0 && c.branch.phase === 'hold' }), DT);
      log?.(c);
    }
    let held = null, swings = 0;
    for (let i = 0; i < 60 * 40; i++) {
      const to = plan.at(Math.min(swings, plan.length - 1)), target = to.vine ? to.vine.anchor : to.place;
      const toward = Math.atan2(target.x - c.position.x, target.z - c.position.z);
      const more = {};
      // Goes round a vine it doesn't want by diving briefly as it passes.
      if (to.past) more.crouchHeld = Math.hypot(to.past.anchor.x - c.position.x, to.past.anchor.z - c.position.z) < 2.5;
      let push = 1;
      if (c.swinger.active) {
        if (held !== c.swinger.vine) { held = c.swinger.vine; swings++; }
        const next = plan.at(Math.min(swings, plan.length - 1)), aim = next.vine ? next.vine.anchor : next.place;
        const yaw = Math.atan2(aim.x - c.swinger.vine.anchor.x, aim.z - c.swinger.vine.anchor.z);
        const going = c.velocity.x * Math.sin(yaw) + c.velocity.z * Math.cos(yaw);
        more.jumpPressed = going > (next.speed ?? 2.5) * 0.6 && c.velocity.y > (next.rise ?? 1.6);
        push = going >= 0 ? 1 : -1;
        c.step(stick(yaw, 0, push, more), DT);
      } else c.step(stick(toward, 0, push, more), DT);
      log?.(c);
      if (c.grounded) return 'the ground';
      if (c.branch.active && c.branch.phase === 'hold') return c.branch.limb.data.name;
      if (c.climber.active && c.climber.phase === 'hold') return c.climber.limb.data.name;
    }
    return 'nowhere';
  };
  const alongBranch = (name, at) => { const { branch } = branchOf(name); return branch.at(branch.length * at, { centre: new Vector3(), axis: new Vector3(), radius: 0 }).centre.clone(); };

  { // The whole thing without a break: climb, run, jump, glide, catch, swing, let go, land.
    const story = [];
    let look = null;
    const log = (c) => { look ??= watch(c); look(); if (story.at(-1) !== c.state) story.push(c.state); };
    const c = climbTo('Lookout branch 1', log);
    const on = c.branch.limb?.data.name;
    const end = on ? goFrom(c, [{ vine: vines[1] }, { place: alongBranch('Far branch 1', 0.6) }], log) : 'never got onto the branch';
    const wanted = ['climb', 'pullUp', 'sprint', 'crouch', 'rise', 'glide', 'swing', 'glide', 'flare', 'land'];
    let at = 0;
    for (const state of story) if (state === wanted[at]) at++;
    check('full run: climb, run, jump, glide, swing, land', end === 'Far branch 1' && at === wanted.length, `ends on ${end}: ${story.join(' ')}`);
    check('full run: nothing jumps', look.seen.step < 0.27 && look.seen.turn < 0.3, `largest step ${look.seen.step.toFixed(3)} m, turn ${degrees(look.seen.turn)} degrees`);
  }
  { // Running off the end instead of jumping arrives lower, and can still catch the vine.
    const c = climbTo('Lookout branch 1');
    let offered = 0;
    const end = goFrom(c, [{ vine: vines[1] }, { place: alongBranch('Far branch 1', 0.6) }], (it) => { it.sinceJumpPressed = 1; if (it.swinger.active) offered++; });
    check('the vine can be caught from a low glide too', offered > 0, `${offered > 0 ? 'caught' : 'missed'}, ends on ${end}`);
  }
  { // Nobody has to aim well: flown past at up to 1.5 m, from 30 degrees off, it still takes hold.
    let caught = 0, tries = 0, refused = 0, steered = 0, dived = 0;
    const missed = [];
    for (const which of [1, 2, 3]) for (const off of [-1.5, -0.8, 0, 0.8, 1.5]) for (const lean of [-0.5, 0, 0.5]) for (const how of ['push', 'away', 'dive']) {
      const c = new CharacterMovement(physics, new Vector3(0, 3, 0), index, createVines(layout.vines, limbs));
      const vine = c.swinger.vines[which], from = { x: vine.anchor.x, z: vine.anchor.z - 6 };
      // Every other one is still swinging from the last time.
      if (tries % 2) { vine.hold(vine.anchor.clone().add(new Vector3(1.5, -5, 1)), 5.4); vine.letGo(); for (let i = 0; i < 40; i++) vine.step(DT); }
      c.position.set(from.x + off, vine.anchor.y - 4, from.z);
      c.velocity.set(0, 0, 6); c.root.copy(c.position);
      let held = false;
      run(c, 1.8, () => stick(lean, how === 'away' ? (off < 0 ? 1 : -1) : 0, how === 'away' ? 0 : 1, { crouchHeld: how === 'dive' }), () => { held ||= c.swinger.active; });
      if (how === 'push') { tries++; if (held) caught++; else missed.push(`${off}/${lean}`); }
      else if (how === 'away') { steered++; if (!held) refused++; } else { steered++; if (!held) dived++; }
    }
    check('catches vines by itself from a poor aim', caught / tries > 0.85, `${caught} of ${tries}${missed.length ? `, missed ${missed}` : ''}`);
    check('steering away or diving goes past them', refused + dived >= steered * 0.9, `${refused + dived} of ${steered}`);
  }
  { // Lookout round the vine to Far's trunk.
    const c = climbTo('Lookout branch 1');
    const end = goFrom(c, [{ place: trunkOf('Far').samples[8].centre, past: vines[1] }]);
    check('open glide reaches the far trunk', end.startsWith('Far'), `ends on ${end}`);
  }
  { // Two vines in a row.
    const c = climbTo('Far branch 2');
    const end = goFrom(c, [{ vine: vines[2] }, { vine: vines[3], rise: 1.2 }, { place: alongBranch('End branch 1', 0.6) }]);
    check('twin vines lead to the last tree', end.startsWith('End'), `ends on ${end}`);
  }
  { // The practice vine, from the ground.
    const { anchor } = vines[0];
    const c = make(anchor.x, 3, anchor.z - 2.2);
    run(c, 1.5, still);
    for (let i = 0; i < 200 && !c.swinger.active; i++) c.step(stick(0, 0, 1, { jumpHeld: true, jumpPressed: c.position.z > anchor.z - 1.3 && c.grounded }), DT);
    const caught = c.swinger.active;
    run(c, 6, () => stick(0, 0, c.velocity.z >= 0 ? 1 : -1));
    check('practice vine works from the ground', caught && c.swinger.active, `swinging, ${c.velocity.length().toFixed(1)} m/s`);
  }
  { // Four minutes of frantic play in the glade: never lost, never snapping.
    let seed = 5, bad = 0, worst = { step: 0, turn: 0 }, where = '';
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), seen = new Set();
    const perches = index.junctions.filter(({ trunk }) => ['Lookout', 'Arch', 'Far', 'Twin', 'End'].includes(trunk.data.name));
    let c = null, look = null, now = [0, 1, {}];
    for (let i = 0; i < 240 * 60; i++) {
      if (!c || i % 720 === 0) {
        const { branch } = perches[Math.floor(random() * perches.length)];
        c = make(0, 3, 0);
        c.branch.enter(branch); c.branch.phase = 'hold'; c.branch.facing = 1; c.branch.along = branch.length * 0.6; c.branch.poseAt(c.branch.along, 1, c.branch);
        c.step(still, DT);
        look = watch(c);
      }
      if (i % 40 === 0) now = [random() * 2 - 1, random() * 2 - 0.8, { sprint: random() < 0.5, crouchHeld: random() < 0.2, actionHeld: random() < 0.2 }];
      look.seen.turn = 0;
      c.step(stick(c.yaw, now[0], now[1], { ...now[2], jumpPressed: random() < 0.02 }), DT);
      look();
      seen.add(c.state);
      if (look.seen.turn > worst.turn) { worst.turn = look.seen.turn; where = c.state; }
      worst.step = Math.max(worst.step, look.seen.step);
      const floor = physics.floorBelow(c.position.x, c.position.y + 1, c.position.z, 60);
      if (!Number.isFinite(c.position.x + c.attitude.w) || floor === null || c.position.y < floor - 0.3) bad++;
    }
    check('random air play: never lost', bad === 0, `${bad} bad steps`);
    check('random air play: no snapping', worst.step < 0.42 && worst.turn < 0.35, `largest step ${worst.step.toFixed(3)} m, turn ${degrees(worst.turn)} degrees in ${where}`);
    check('random air play: every state seen', ['glide', 'dive', 'flare', 'swing', 'land', 'grab', 'fall', 'rise'].every((state) => seen.has(state)), `${seen.size} states`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} failed` : '\nAll air checks passed');
process.exit(failures ? 1 : 0);
