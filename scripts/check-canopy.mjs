/**
 * Checks the high routes without a browser: that every great tree can be climbed from the
 * ground and every branch reached, that every route between trees can be made with ordinary
 * inputs, and that nothing snaps on the way. Runs as part of: npm run check:movement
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
  const { GREAT_TREES, ROUTES } = await load('/src/world/canopy.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { createVines } = await load('/src/world/vine.ts');
  const { River } = await load('/src/world/river.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const make = (x, y, z) => { const c = new CharacterMovement(physics, new Vector3(x, y, z), index, createVines(layout.vines, limbs), new River()); c.root.copy(c.position); return c; };
  const great = GREAT_TREES.map(({ name }) => name);
  const junctions = index.junctions.filter(({ trunk }) => great.includes(trunk.data.name));
  const trunkOf = (name) => limbs.find((limb) => limb.data.name === name);
  const worst = { step: 0, turn: 0, where: '' };
  const steps = (c) => {
    const place = c.root.clone(), turn = c.attitude.clone();
    return () => {
      const [far, round] = [c.root.distanceTo(place), c.attitude.angleTo(turn)];
      if (round > worst.turn) worst.where = c.state;
      worst.step = Math.max(worst.step, far); worst.turn = Math.max(worst.turn, round);
      place.copy(c.root); turn.copy(c.attitude);
    };
  };

  { // From the ground up every trunk, then across onto each branch.
    const wanted = GREAT_TREES.reduce((sum, { boughs }) => sum + boughs.length, 0);
    check('every branch grows from its trunk', junctions.length === wanted, `${junctions.length} of ${wanted}`);
    let reached = 0, inside = 9;
    for (const { trunk, branch, out, top } of junctions) {
      const tries = [];
      // Just to one side of the branch, where there is room to pass it. Something may lean on the other.
      for (const turn of [0.75, -0.75]) {
      const foot = trunk.samples[2].centre;
      const side = Math.atan2(out.x, out.z) + turn;
      const start = trunk.samples[2].radius + 0.9;
      const c = make(foot.x + Math.sin(side) * start, foot.y + 1, foot.z + Math.cos(side) * start), look = steps(c);
      const play = (intent) => { c.step(intent, DT); look(); if (c.climber.active) inside = Math.min(inside, trunk.gap(c.climber.centre)); };
      for (let i = 0; i < 60; i++) play(still);
      const facing = () => Math.atan2(foot.x - c.position.x, foot.z - c.position.z);
      for (let i = 0; i < 240 && !c.canClimb; i++) play(stick(facing(), 0, 0.7));
      play({ ...stick(facing(), 0, 0), actionPressed: true });
      for (let i = 0; i < 50; i++) play(still);
      for (let i = 0; i < 60 * 30 && c.climber.active && c.position.y < top.y - 0.2; i++) play(stick(c.yaw, 0, 1, { sprint: true }));
      for (let i = 0; i < 60 * 14 && !c.branch.active; i++) play(stick(c.yaw, 0.9 * Math.sign(turn), 0));
      for (let i = 0; i < 80; i++) play(still);
      if (c.branch.active && c.branch.limb === branch) { reached++; tries.length = 0; break; }
      tries.push(`      ${branch.data.name}: ${c.state} at ${(c.position.y - groundHeight(foot.x, foot.z)).toFixed(1)} m, wanted ${(top.y - groundHeight(foot.x, foot.z)).toFixed(1)}`);
      }
      if (tries.length) console.log(tries.join('\n'));
    }
    check('every branch can be climbed to from the ground', reached === junctions.length, `${reached} of ${junctions.length}`);
    check('the body stays outside the bark', inside > 0.15, `nearest ${inside.toFixed(2)} m`);
  }

  { // Run out, jump, and steer for the next tree.
    let made = 0;
    for (const { from, to } of ROUTES) {
      const { branch } = index.junctions.find((j) => j.branch.data.name === from);
      const target = to === 'water' ? null : trunkOf(to).samples[4].centre;
      const ends = [];
      // Not only from one perfect take-off.
      for (const leave of [0.72, 0.8, 0.88]) {
        const c = make(0, 3, 0);
        c.branch.enter(branch); c.branch.phase = 'hold'; c.branch.facing = 1; c.branch.along = branch.length * 0.35; c.branch.poseAt(c.branch.along, 1, c.branch);
        c.step(still, DT);
        const look = steps(c), axis = branch.samples.at(-1).axis, yaw = Math.atan2(axis.x, axis.z);
        for (let i = 0; i < 400 && c.branch.active && c.branch.limb === branch; i++) { c.step(stick(yaw, 0, 1, { sprint: true, jumpPressed: c.branch.along > branch.length * leave }), DT); look(); }
        let end = 'nowhere';
        for (let i = 0; i < 60 * 15; i++) {
          const toward = target ? Math.atan2(target.x - c.position.x, target.z - c.position.z) : yaw;
          // A vine in the way is passed by with a short dive, as a player would.
          const vine = c.swinger.active;
          c.step(vine ? stick(toward, 0, c.velocity.x * Math.sin(toward) + c.velocity.z * Math.cos(toward) >= 0 ? 1 : -1, { jumpPressed: c.velocity.y > 1.2 && c.velocity.x * Math.sin(toward) + c.velocity.z * Math.cos(toward) > 1.5 }) : stick(toward, 0, target ? 1 : 0, { crouchHeld: !target }), DT);
          look();
          if (c.swimmer.active) end = 'water';
          else if (c.branch.active && c.branch.phase === 'hold') end = c.branch.limb.data.name;
          else if (c.climber.active && c.climber.phase === 'hold') end = c.climber.limb.data.name;
          else if (c.grounded) end = `the ground at ${c.position.x.toFixed(1)}, ${c.position.z.toFixed(1)}`;
          if (end !== 'nowhere') break;
        }
        ends.push(end);
      }
      const good = ends.filter((end) => end.startsWith(to)).length;
      if (good >= 2) made++;
      if (good < 3) console.log(`      ${from} to ${to}: ${ends.join(', ')}`);
    }
    check('every route between trees can be made', made === ROUTES.length, `${made} of ${ROUTES.length}`);
  }

  { // Up the leaning trunk from the ground, then onto the tree it rests on.
    const { position: [x, y, z], yaw, pitch, length, radius } = layout.logs.find((log) => log.pitch);
    const along = Math.atan2(Math.cos(yaw), -Math.sin(yaw));
    for (const sprint of [false, true]) {
      const c = make(x - Math.sin(along) * length * 0.62, 2, z - Math.cos(along) * length * 0.62), look = steps(c);
      for (let i = 0; i < 40; i++) { c.step(still, DT); look(); }
      let top = c.position.y;
      for (let i = 0; i < 60 * 14 && !c.canClimb; i++) { c.step(stick(along, 0, 1, { sprint }), DT); look(); top = Math.max(top, c.position.y); }
      const high = top - y - Math.sin(pitch) * length * 0.5 - radius;
      c.step({ ...stick(along, 0, 0), actionPressed: true }, DT);
      for (let i = 0; i < 60; i++) { c.step(still, DT); look(); }
      check(`${sprint ? 'runs' : 'walks'} up the leaning trunk to the Elder`, high > -0.7 && c.climber.active && c.climber.limb.data.name === 'Elder', `${top.toFixed(1)} m up, then ${c.state}`);
    }
  }
  check('nothing jumps on the way', worst.step < 0.3 && worst.turn < 0.35, `largest step ${worst.step.toFixed(3)} m, turn ${((worst.turn * 180) / Math.PI).toFixed(1)} degrees in ${worst.where}`);

  { // Frantic play high up: never lost, never inside a tree.
    let seed = 11, bad = 0, inside = 9, step = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), seen = new Set(), last = new Vector3();
    let c = null, now = [0, 1, {}];
    for (let i = 0; i < 150 * 60; i++) {
      if (!c || i % 720 === 0) {
        const { branch } = junctions[Math.floor(random() * junctions.length)];
        c = make(0, 3, 0);
        c.branch.enter(branch); c.branch.phase = 'hold'; c.branch.facing = 1; c.branch.along = branch.length * 0.6; c.branch.poseAt(c.branch.along, 1, c.branch);
        c.step(still, DT);
        last.copy(c.root);
      }
      if (i % 40 === 0) now = [random() * 2 - 1, random() * 2 - 0.8, { sprint: random() < 0.5, crouchHeld: random() < 0.2, actionHeld: random() < 0.2 }];
      c.step(stick(c.yaw, now[0], now[1], { ...now[2], jumpPressed: random() < 0.02 }), DT);
      step = Math.max(step, c.root.distanceTo(last));
      last.copy(c.root);
      seen.add(c.state);
      const middle = c.climber.active ? c.climber.centre : last.clone().setY(last.y + 0.26);
      for (const limb of index.near(middle)) inside = Math.min(inside, limb.gap(middle));
      const floor = physics.floorBelow(c.position.x, c.position.y + 1, c.position.z, 60);
      if (!Number.isFinite(c.position.x + c.attitude.w) || floor === null || c.position.y < floor - 0.3) bad++;
    }
    check('random play in the canopy: never lost', bad === 0 && step < 0.42, `${bad} bad steps, largest ${step.toFixed(3)} m, ${seen.size} states`);
    check('random play in the canopy: never inside bark', inside > -0.02, `nearest ${inside.toFixed(3)} m`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} canopy checks FAILED` : '\nAll canopy checks passed');
process.exit(failures ? 1 : 0);
