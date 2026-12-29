/**
 * Checks the stands of great branching trees beyond the first wood without a browser: that there
 * are enough of them, that nothing is in the way, that their trees can be climbed and jumped
 * between with ordinary inputs, and that their vines can be reached. Also that each kind of wood is
 * there to be found. Runs as part of: npm run check:movement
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
  const { Wilds, woodsAt } = await load('/src/world/wild.ts');
  const { solidLayer } = await load('/src/world/solid.ts');
  const { Stream } = await load('/src/world/stream.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const wilds = new Wilds(layout);
  const vines = createVines(layout.vines, limbs);
  const stream = new Stream([solidLayer(wilds, physics, index, stems, vines)]);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const make = (x, y, z) => { const c = new CharacterMovement(physics, new Vector3(x, y, z), index, vines); c.root.copy(c.position); return c; };
  const inside = ({ x, z }) => Math.hypot(x, z) < 470;
  const stands = wilds.standsNear(-500, -500, 500, 500).filter(inside);

  {
    const things = wilds.within(-500, -500, 500, 500);
    let [room, thin] = [Infinity, 0];
    for (const stand of stands) for (const { x, z } of [...things.giants, ...things.trees]) room = Math.min(room, Math.hypot(x - stand.x, z - stand.z) - stand.radius);
    for (const { climbers } of stands) for (const { limbs: made } of climbers) thin += new LimbIndex(made.map((limb) => new Limb(limb))).junctions.length !== 3;
    const nearest = Math.min(...stands.map(({ x, z }) => Math.hypot(x, z)));
    check('stands to be found', stands.length > 50 && nearest < 190 && thin === 0, `${stands.length}, the nearest ${nearest.toFixed(0)} m from the start, ${stands.reduce((sum, { climbers }) => sum + climbers.length, 0)} trees`);
    check('room to jump about in them', room > 3, `nearest other tree ${room.toFixed(1)} m outside`);
    const share = { larch: 0, stones: 0, hollow: 0, old: 0 };
    let all = 0;
    for (let x = -490; x < 490; x += 9) for (let z = -490; z < 490; z += 9) {
      if (!inside({ x, z })) continue;
      const here = woodsAt(x, z);
      const [name, most] = Object.entries(here).sort((a, b) => b[1] - a[1])[0];
      share[most > 0.5 ? name : 'old']++;
      all++;
    }
    check('every kind of wood', Object.values(share).every((n) => n / all > 0.1), Object.entries(share).map(([name, n]) => `${name} ${((n / all) * 100).toFixed(0)}%`).join(', '));
    check('trees and rocks of each', things.trees.filter(({ larch }) => larch).length > 1500 && things.rocks.length > 2500, `${things.trees.filter(({ larch }) => larch).length} larches of ${things.trees.length + things.giants.length} trees, ${things.rocks.length} rocks`);
  }

  // A few from all over, played through.
  const some = [0.08, 0.35, 0.62, 0.9].map((share) => stands[Math.floor(share * stands.length)]);
  const worst = { step: 0, turn: 0 };
  const play = (c, intent) => {
    const [place, turn] = [c.root.clone(), c.attitude.clone()];
    c.step(intent, DT);
    worst.step = Math.max(worst.step, c.root.distanceTo(place)); worst.turn = Math.max(worst.turn, c.attitude.angleTo(turn));
  };
  const totals = { climbs: 0, climbed: 0, routes: 0, made: 0, low: 0, held: 0, swings: 0, swung: 0 };
  let [bad, played, buried] = [0, 0, 9];
  let seed = 5;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const { x, z, climbers } of some) {
    stream.finish(x, z);
    const names = climbers.map(({ name }) => name);
    const own = index.junctions.filter(({ trunk }) => names.includes(trunk.data.name));
    const get = (name) => own.find(({ branch }) => branch.data.name === name);
    const report = (text) => console.log(`      ${text}`);

    for (const { trunk, branch, out, top } of own.slice(0, 6)) { // Up from the ground and on to the branch.
      totals.climbs++;
      let end = '';
      // Beside the branch, or up the far side where lower ones are in the way, then round.
      for (const turn of [0.75, -0.75, Math.PI]) {
        const foot = trunk.samples[2].centre;
        const side = Math.atan2(out.x, out.z) + turn;
        const start = trunk.samples[2].radius + 0.9;
        const c = make(foot.x + Math.sin(side) * start, foot.y + 1, foot.z + Math.cos(side) * start);
        const facing = () => Math.atan2(foot.x - c.position.x, foot.z - c.position.z);
        for (let i = 0; i < 60; i++) play(c, still);
        for (let i = 0; i < 240 && !c.canClimb; i++) play(c, stick(facing(), 0, 0.7));
        play(c, { ...stick(facing(), 0, 0), actionPressed: true });
        for (let i = 0; i < 50; i++) play(c, still);
        for (let i = 0; i < 1800 && c.climber.active && c.position.y < top.y - 0.2; i++) play(c, stick(c.yaw, 0, 1, { sprint: true }));
        for (let i = 0; i < 840 && !c.branch.active; i++) play(c, stick(c.yaw, 0.9 * Math.sign(turn), 0));
        for (let i = 0; i < 80; i++) play(c, still);
        end = `${c.state} at ${(c.position.y - foot.y).toFixed(1)} m, wanted ${(top.y - foot.y).toFixed(1)}`;
        if (c.branch.active && c.branch.limb === branch) { end = ''; break; }
      }
      if (end) report(`${branch.data.name}: ${end}`); else totals.climbed++;
    }

    const runOut = (branch, leave) => {
      const c = make(x, groundHeight(x, z) + 3, z);
      c.branch.enter(branch); c.branch.phase = 'hold'; c.branch.facing = 1; c.branch.along = branch.length * 0.35; c.branch.poseAt(c.branch.along, 1, c.branch);
      c.step(still, DT);
      const { axis } = branch.samples.at(-1);
      const yaw = Math.atan2(axis.x, axis.z);
      for (let i = 0; i < 400 && c.branch.active && c.branch.limb === branch; i++) play(c, stick(yaw, 0, 1, { sprint: true, jumpPressed: c.branch.along > branch.length * leave }));
      return c;
    };
    climbers.forEach((_, k) => { // Low branches on to the next tree, high ones back, all the way round.
      for (const [which, to] of [[1, (k + 1) % climbers.length], [2, (k + climbers.length - 1) % climbers.length]]) {
        totals.routes++;
        const target = index.junctions.find(({ trunk }) => trunk.data.name === names[to]).trunk.samples[4].centre;
        const ends = [0.72, 0.8, 0.88].map((leave) => {
          const c = runOut(get(`${names[k]} branch ${which}`).branch, leave);
          for (let i = 0; i < 900; i++) {
            const toward = Math.atan2(target.x - c.position.x, target.z - c.position.z);
            const going = c.velocity.x * Math.sin(toward) + c.velocity.z * Math.cos(toward);
            play(c, c.swinger.active ? stick(toward, 0, going >= 0 ? 1 : -1, { jumpPressed: c.velocity.y > 1.2 && going > 1.5 }) : stick(toward, 0, 1));
            if (c.branch.active && c.branch.phase === 'hold') return c.branch.limb.data.name;
            if (c.climber.active && c.climber.phase === 'hold') return c.climber.limb.data.name;
            if (c.grounded) return 'the ground';
          }
          return 'nowhere';
        });
        if (ends.filter((end) => end.startsWith(names[to])).length >= 2) totals.made++;
        else report(`${names[k]} branch ${which} to ${names[to]}: ${ends.join(', ')}`);
      }
    });

    for (const vine of vines.filter(({ data }) => names.includes(data.limb.split(' ')[0]))) {
      const tip = vine.anchor.y - vine.length - groundHeight(vine.anchor.x, vine.anchor.z);
      if (tip < 2) { // Run at from the ground and jumped for.
        totals.low++;
        let held = false;
        for (let k = 0; k < 6 && !held; k++) {
          const from = new Vector3(vine.anchor.x + Math.sin(k) * 4.5, 0, vine.anchor.z + Math.cos(k) * 4.5);
          const c = make(from.x, groundHeight(from.x, from.z) + 0.3, from.z);
          for (let i = 0; i < 40; i++) play(c, still);
          for (let i = 0; i < 200 && !held; i++) {
            const far = Math.hypot(vine.anchor.x - c.position.x, vine.anchor.z - c.position.z);
            play(c, stick(k + Math.PI, 0, 1, { jumpPressed: c.grounded && far < 2.2, jumpHeld: true }));
            held = c.swinger.active;
          }
        }
        if (held) totals.held++; else report(`vine on ${vine.data.limb}, ${tip.toFixed(1)} m up, was not caught`);
      } else { // Leapt for from the tree across the ring.
        totals.swings++;
        let held = false;
        for (const { branch } of own.filter(({ branch: one }) => one.data.name !== vine.data.limb && one.data.name.endsWith('3'))) {
          for (const leave of [0.75, 0.88]) {
            if (held) break;
            const c = runOut(branch, leave);
            for (let i = 0; i < 600 && !c.grounded && !c.onTree && !held; i++) {
              play(c, stick(Math.atan2(vine.anchor.x - c.position.x, vine.anchor.z - c.position.z), 0, 1));
              held = c.swinger.active;
            }
          }
        }
        if (held) totals.swung++; else report(`vine on ${vine.data.limb}, ${tip.toFixed(1)} m up, was not reached`);
      }
    }

    { // Frantic play: never lost, never inside a tree.
      let c = null, now = [0, 1, {}];
      const last = new Vector3();
      for (let i = 0; i < 1800; i++) {
        if (i % 450 === 0) c = runOut(own[Math.floor(random() * own.length)].branch, 0.5 + random() * 0.4);
        if (i % 40 === 0) now = [random() * 2 - 1, random() * 2 - 0.8, { sprint: random() < 0.5, crouchHeld: random() < 0.2, actionHeld: random() < 0.2 }];
        stream.ensure(stream.layers[0], c.position.x, c.position.z, 9);
        play(c, stick(c.yaw, now[0], now[1], { ...now[2], jumpPressed: random() < 0.02 }));
        last.copy(c.climber.active ? c.climber.centre : c.root);
        if (!c.climber.active) last.y += 0.26;
        for (const limb of index.near(last)) buried = Math.min(buried, limb.gap(last));
        const floor = physics.floorBelow(c.position.x, c.position.y + 1, c.position.z, 60);
        if (!Number.isFinite(c.position.x + c.attitude.w) || floor === null || c.position.y < floor - 0.3) bad++;
        played++;
      }
    }
  }
  check('branches can be climbed to from the ground', totals.climbed === totals.climbs, `${totals.climbed} of ${totals.climbs}`);
  check('jumps from tree to tree, right round each', totals.made === totals.routes, `${totals.made} of ${totals.routes}`);
  check('low vines can be jumped for from the ground', totals.held === totals.low && totals.low > 0, `${totals.held} of ${totals.low}`);
  check('high vines can be leapt for from another tree', totals.swung === totals.swings && totals.swings > 0, `${totals.swung} of ${totals.swings}`);
  check('nothing jumps on the way', worst.step < 0.42 && worst.turn < 0.35, `largest step ${worst.step.toFixed(3)} m, turn ${((worst.turn * 180) / Math.PI).toFixed(1)} degrees`);
  check('random play: never lost or inside bark', bad === 0 && buried > -0.02, `${bad} bad of ${played}, nearest ${buried.toFixed(3)} m`);
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} stand checks FAILED` : '\nAll stand checks passed');
process.exit(failures ? 1 : 0);
