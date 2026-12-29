/**
 * Checks that every trunk in the forest can be climbed, without a browser: up from the ground, as
 * high as it goes, round it and back down, following the bark that is drawn, with nothing snapping.
 * `node scripts/check-trees.mjs 0 2` does the first of two halves. Runs as part of: npm run check:movement
 */
import { createServer } from 'vite';

const [part = 0, parts = 1] = process.argv.slice(2).map(Number);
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
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const started = performance.now();
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  console.log(`      trunks made ready in ${(performance.now() - started).toFixed(0)} ms`);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const [sole, forward, off] = [new Vector3(), new Vector3(), new Vector3()];

  for (const [kind, all, foot] of [['slender', stems.trees, 0], ['great', stems.giants, 1.95]]) {
    const spots = kind === 'great' ? layout.giants : layout.trees;
    const mine = all.map((stem, i) => ({ stem, spot: spots[i], i })).filter(({ stem }) => stem.data.climbable).filter((_, i) => i % parts === part);
    let [on, top, down, lowest, tries] = [0, 0, 0, 99, 0];
    const worst = { step: 0, turn: 0, turnIn: '', deep: 0, away: 0, blocked: [] };
    for (const { stem, spot, i } of mine) {
      let result = 'no way on';
      // From a few sides: another tree, a rock or the river may be in the way of one.
      for (let side = 0; side < 5; side++) {
        const angle = i * 2.4 + side * 1.26;
        const out = (foot ? spot.radius * foot : 0.4) + 0.5;
        const [x, z] = [spot.x + Math.sin(angle) * out, spot.z + Math.cos(angle) * out];
        const c = new CharacterMovement(physics, new Vector3(x, groundHeight(x, z) + 0.3, z), index, createVines([], limbs), new River());
        tries++;
        const last = c.root.clone(), turned = c.attitude.clone();
        const play = (intent) => {
          c.step(intent, DT);
          const [step, turn] = [c.root.distanceTo(last), c.attitude.angleTo(turned)];
          worst.step = Math.max(worst.step, step);
          if (turn > worst.turn) { worst.turn = turn; worst.turnIn = `${stem.data.name} ${c.state} at ${(c.position.y - spot.y).toFixed(1)} m`; }
          last.copy(c.root); turned.copy(c.attitude);
          if (c.climber.phase !== 'hold' || c.climber.limb !== stem) return;
          // Under the shoulders and hips, the drawn bark should be close to the soles.
          forward.set(0, 0, 1).applyQuaternion(c.attitude);
          off.set(0, 1, 0).applyQuaternion(c.attitude);
          for (const way of [0.2, 0, -0.2]) {
            const gap = stem.gap(sole.copy(c.climber.centre).addScaledVector(forward, way).addScaledVector(off, -0.26));
            worst.deep = Math.max(worst.deep, -gap); worst.away = Math.max(worst.away, gap);
          }
        };
        const facing = () => Math.atan2(spot.x - c.position.x, spot.z - c.position.z);
        for (let k = 0; k < 40; k++) { c.step(still, DT); last.copy(c.root); turned.copy(c.attitude); }
        // Long enough to walk into the deepest fold of the widest.
        for (let k = 0; k < 300 && !c.canClimb; k++) play(stick(facing(), 0, 0.5));
        c.yaw = facing();
        play({ ...stick(facing(), 0, 0), actionPressed: true });
        for (let k = 0; k < 45; k++) play(still);
        if (c.climber.limb !== stem || c.climber.phase !== 'hold') continue;
        result = 'stopped';
        // Once round at the foot, where the buttresses are, then up.
        for (let k = 0; k < 60 * (kind === 'great' ? 9 : 3); k++) play(stick(c.yaw, k % 720 < 400 ? 1 : -1, 0.12, { sprint: true }));
        const before = c.climber.limb === stem;
        for (let k = 0; k < 60 * 22 && c.climber.limb === stem && stem.nearest(c.climber.centre) < stem.climbEnd - 0.05; k++) play(stick(c.yaw, 0, 1, { sprint: true }));
        const reached = c.climber.limb === stem && stem.nearest(c.climber.centre) >= stem.climbEnd - 0.06;
        const high = c.position.y - spot.y;
        if (!before || !reached) { result = `${c.state} at ${high.toFixed(1)} m`; continue; }
        lowest = Math.min(lowest, high);
        for (let k = 0; k < 60 * 26 && !c.grounded; k++) play(stick(c.yaw, 0, -1, { sprint: true }));
        for (let k = 0; k < 40; k++) play(still);
        if (c.grounded && Math.abs(c.position.y - physics.floorBelow(c.position.x, c.position.y + 0.5, c.position.z, 4)) < 1.4) { result = 'done'; break; }
        result = `came down to ${c.state} at ${(c.position.y - spot.y).toFixed(1)} m`;
      }
      if (result !== 'no way on') on++;
      if (result === 'done') { top++; down++; } else worst.blocked.push(`${stem.data.name} at ${spot.x.toFixed(1)}, ${spot.z.toFixed(1)}: ${result}`);
    }
    for (const line of worst.blocked) console.log(`      ${line}`);
    check(`every ${kind} tree can be climbed to its top and down again`, top === mine.length, `${top} of ${mine.length}, got on ${on}, least height ${lowest.toFixed(1)} m`);
    check(`paws stay on the bark of ${kind} trees`, worst.deep < 0.14 && worst.away < 0.14, `at most ${worst.deep.toFixed(3)} m in, ${worst.away.toFixed(3)} m off`);
    check(`nothing snaps on ${kind} trees`, worst.step < 0.2 && worst.turn < 0.3, `largest step ${worst.step.toFixed(3)} m, turn ${((worst.turn * 180) / Math.PI).toFixed(1)} degrees, ${worst.turnIn}`);
  }

  { // Walking into a great tree from any side, even into a fold or against the flank of a buttress, offers Climb.
    let [offered, tries] = [0, 0];
    for (const [i, stem] of stems.giants.entries()) {
      if (!stem.data.climbable || i % parts !== part || i > 40) continue;
      const { x, z, radius } = layout.giants[i];
      for (let k = 0; k < 8; k++) {
        const angle = k * 0.785 + i, out = radius * 1.95 + 0.5;
        const [sx, sz] = [x + Math.sin(angle) * out, z + Math.cos(angle) * out];
        // Another tree, a rock or a log in between is no fault of this one.
        if (physics.overlap(new Vector3(sx, groundHeight(sx, sz) + 0.5, sz), 0.35, off) > 0) continue;
        const c = new CharacterMovement(physics, new Vector3(sx, groundHeight(sx, sz) + 0.3, sz), index, [], new River());
        const before = new Vector3();
        let slow = 0;
        for (let n = 0; n < 400 && slow < 25; n++) {
          before.copy(c.position);
          c.step(n < 20 ? still : stick(angle + Math.PI, 0, 0.6), DT);
          slow = n > 40 && before.distanceTo(c.position) < 0.0015 ? slow + 1 : 0;
        }
        if (Math.hypot(c.position.x - x, c.position.z - z) > out) continue;
        tries++;
        if (c.canClimb) offered++;
        else console.log(`      Giant ${i} from ${angle.toFixed(1)}: gap ${stem.gap(c.position).toFixed(2)}, ${c.state}`);
      }
    }
    check('walking into a great tree always offers Climb', offered === tries && tries > 50, `${offered} of ${tries}`);
  }

  { // Frantic play from trunk to trunk: never lost, never inside a tree, never snapping.
    let seed = 23 + part, bad = 0, inside = 9, caught = 0, c = null, now = [0, 1, {}], was = null;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), seen = new Set(), last = new Vector3(), worst = { step: 0, turn: 0, where: '' };
    const turned = still && new CharacterMovement(physics, new Vector3(0, 3, 0), index).attitude.clone();
    const all = [...stems.trees, ...stems.giants].filter((stem) => stem.data.climbable);
    for (let i = 0; i < 200 * 60; i++) {
      if (!c || i % 900 === 0) {
        const { centre, radius } = all[Math.floor(random() * all.length)].samples[2 + Math.floor(random() * 22)];
        const angle = random() * 6.28;
        c = new CharacterMovement(physics, new Vector3(centre.x + Math.sin(angle) * (radius + 0.3), centre.y, centre.z + Math.cos(angle) * (radius + 0.3)), index, createVines(layout.vines, limbs), new River());
        c.yaw = angle + Math.PI;
        c.step({ ...still, actionPressed: true }, DT);
        for (let k = 0; k < 50; k++) c.step(still, DT);
        last.copy(c.root); turned.copy(c.attitude); was = null;
      }
      if (i % 40 === 0) now = [random() * 2 - 1, random() * 2 - 0.8, { sprint: random() < 0.6, crouchHeld: random() < 0.1, actionHeld: random() < 0.2 }];
      c.step(stick(c.yaw, now[0], now[1], { ...now[2], jumpPressed: random() < 0.03 }), DT);
      const [step, turn] = [c.root.distanceTo(last), c.attitude.angleTo(turned)];
      worst.step = Math.max(worst.step, step);
      if (turn > worst.turn) { worst.turn = turn; worst.where = `${c.state} after ${was?.data.name}`; }
      last.copy(c.root); turned.copy(c.attitude);
      seen.add(c.state);
      if (c.climber.limb && c.climber.limb !== was) { if (was) caught++; was = c.climber.limb; }
      const middle = c.climber.active ? c.climber.centre : c.position.clone().setY(c.position.y + 0.26);
      for (const limb of index.near(middle)) inside = Math.min(inside, limb.gap(middle));
      const floor = physics.floorBelow(c.position.x, c.position.y + 1, c.position.z, 60);
      if (!Number.isFinite(c.position.x + c.attitude.w) || floor === null || c.position.y < floor - 0.4) bad++;
    }
    check('random play among the trees: never lost', bad === 0, `${bad} bad steps, ${seen.size} states, ${caught} times from one trunk to another`);
    check('random play among the trees: never inside bark', inside > -0.05, `nearest ${inside.toFixed(3)} m`);
    check('random play among the trees: no snapping', worst.step < 0.42 && worst.turn < 0.35, `largest step ${worst.step.toFixed(3)} m, turn ${((worst.turn * 180) / Math.PI).toFixed(1)} degrees in ${worst.where}`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} tree checks FAILED` : '\nAll tree checks passed');
process.exit(failures ? 1 : 0);
