/**
 * Checks climbing on rock without a browser: up the crag from every side, along it, down it, over its
 * edges and off it, the cliff by the waterfall and the large boulders, and a long random climb,
 * looking for slips, snaps, sticking and falling through. Runs as part of: npm run check:movement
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
  const { cragConfig } = await load('/src/data/rocks.ts');
  const { climbingConfig } = await load('/src/data/climbing.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { chooseControls } = await load('/src/input/controls.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { River } = await load('/src/world/river.ts');
  const { Rock } = await load('/src/world/rock.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  let started = performance.now();
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  console.log(`      world made in ${(performance.now() - started).toFixed(0)} ms`);
  const stone = new Rock(physics);
  const { x: X, z: Z } = cragConfig;
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const [on, out, at] = [new Vector3(), new Vector3(), new Vector3()];

  const worst = { step: 0, stepIn: '', turn: 0, turnIn: '', deep: 0, deepIn: '', away: 0, awayIn: '', lost: 0, steps: 0, time: 0 };
  const make = (x, z, yaw, y = groundHeight(x, z) + 0.05) => {
    const c = new CharacterMovement(physics, new Vector3(x, y, z), index, [], new River());
    c.yaw = yaw; c.root.copy(c.position);
    const last = c.root.clone(), turned = c.attitude.clone();
    let was = 'fall';
    const where = () => `${was}>${c.state} (${c.position.toArray().map((v) => v.toFixed(2))})`;
    c.play = (intent) => {
      const begun = performance.now();
      c.step(intent, DT);
      if (c.rock.active) { worst.time += performance.now() - begun; worst.steps++; }
      const [step, turn] = [c.root.distanceTo(last), c.attitude.angleTo(turned)];
      // Only what rock climbing does: getting on, staying on and letting go.
      if (c.rock.active || was === 'dismount') {
        if (step > worst.step) { worst.step = step; worst.stepIn = where(); }
        if (turn > worst.turn) { worst.turn = turn; worst.turnIn = where(); }
      }
      if (c.rock.phase === 'hold') {
        for (const { forward, height, radius } of climbingConfig.spheres) {
          at.set(0, height - climbingConfig.bodyHeight, forward).applyQuaternion(c.attitude).add(c.rock.centre);
          const depth = radius - stone.surface(at, on, out);
          if (depth > worst.deep) { worst.deep = depth; worst.deepIn = where(); }
        }
        const away = stone.surface(c.rock.centre, on, out);
        if (away > worst.away) { worst.away = away; worst.awayIn = where(); }
      }
      at.copy(c.position).setY(c.position.y + 0.26);
      if (stone.surface(at, on, out) < -0.02 || c.position.y < groundHeight(c.position.x, c.position.z) - 0.35) c.lost = (c.lost ?? 0) + 1;
      if (c.lost === 5) { worst.lost++; console.log('      inside', where()); }
      last.copy(c.root); turned.copy(c.attitude); was = c.state;
    };
    return c;
  };
  const top = physics.floorBelow(X, 30, Z, 40);
  /** Stands at the foot of the crag, facing it. */
  const beside = (angle, gap = 0.5) => {
    for (let far = 14; far > 4; far -= 0.05) {
      const [x, z] = [X + Math.sin(angle) * far, Z + Math.cos(angle) * far];
      if (stone.surface(at.set(x, groundHeight(x, z) + 0.45, z), on, out) < gap) return make(x, z, angle + Math.PI);
    }
    throw new Error('no crag');
  };
  /** Climbs on from the foot, and some way up. */
  const up = (angle, frames) => {
    const c = beside(angle);
    const into = () => (c.rock.active ? Math.atan2(-c.rock.normal.x, -c.rock.normal.z) : Math.atan2(X - c.position.x, Z - c.position.z));
    for (let f = 0; f < frames || (c.rock.phase !== 'hold' && f < frames + 600); f++) c.play(stick(into(), 0, c.rock.active ? 1 : 0.5, { actionPressed: !c.rock.active && c.canClimb }));
    return c;
  };

  { // From every side to the top, and what stops it.
    let [offered, topped, walked, ledges, jumped] = [0, 0, 0, 0, 0];
    const SIDES = 48, stuck = [], slow = [];
    for (let i = 0; i < SIDES; i++) {
      const angle = (i / SIDES) * Math.PI * 2;
      const c = beside(angle);
      const into = () => Math.atan2(X - c.position.x, Z - c.position.z);
      for (let f = 0; f < 20; f++) c.play(stick(angle + Math.PI, 0, 0));
      if (i % 2) { // Jump at it.
        for (let f = 0; f < 60 && !c.rock.active; f++) c.play(stick(into(), 0, 1, { jumpPressed: f === 0, jumpHeld: true }));
        if (c.rock.active || c.position.y > groundHeight(c.position.x, c.position.z) + 0.6) jumped++;
      } else {
        for (let f = 0; f < 90 && !c.canClimb; f++) c.play(stick(into(), 0, 0.4));
        if (c.canClimb && chooseControls(c, false).top?.label === 'Climb') offered++;
        c.play(stick(into(), 0, 0, { actionPressed: true }));
      }
      let [high, since, standing] = [-9, 0, 0];
      for (let f = 0; f < 60 * 75; f++) {
        // Upwards by the stick, whether it is climbing or crossing a ledge. Climbs on when it meets the next face.
        c.play(stick(into(), 0, 1, { actionPressed: c.grounded && c.canClimb && f % 10 === 0 && c.position.y < top - 1.4 }));
        if (c.grounded) { if (!standing) ledges++; standing = 1; walked++; } else standing = 0;
        if (c.position.y > high + 0.05) { high = c.position.y; since = 0; } else since++;
        if (c.grounded && c.position.y > top - 1.4) { topped++; slow.push(f * DT); break; }
        if (since > 60 * 8) { stuck.push(`${i}: ${c.state} at ${c.position.toArray().map((v) => v.toFixed(1))} n.y ${c.rock.normal.y.toFixed(2)}`); break; }
      }
    }
    check('the Climb button is offered at the foot', offered === SIDES / 2, `${offered} of ${SIDES / 2} sides`);
    check('a jump at it takes hold, or lands on a low ledge', jumped === SIDES / 2, `${jumped} of ${SIDES / 2} sides`);
    check('it can be climbed to the top from every side', topped === SIDES, `${topped} of ${SIDES}, ${ledges} ledges stood on, ${(slow.reduce((a, b) => a + b, 0) / slow.length).toFixed(0)} s on average${stuck.length ? `\n      ${stuck.join('\n      ')}` : ''}`);
  }

  { // Round it sideways, holding on.
    let round = 0, held = 0, frames = 0, still_ = 0;
    for (const way of [1, -1]) for (const start of [0.4, 2.5, 4.6]) {
      const c = up(start, 300);
      const from = Math.atan2(c.position.x - X, c.position.z - Z);
      const look = () => Math.atan2(-c.rock.normal.x, -c.rock.normal.z);
      let quiet = 0;
      for (let f = 0; f < 60 * 25; f++) { const p = c.position.clone(); c.play(stick(look(), way, 0, { sprint: true })); frames++; if (c.rock.active) held++; if (p.distanceTo(c.position) < 0.001) quiet++; }
      still_ += quiet;
      round += Math.abs(Math.atan2(Math.sin(Math.atan2(c.position.x - X, c.position.z - Z) - from), Math.cos(Math.atan2(c.position.x - X, c.position.z - Z) - from)));
    }
    check('it goes round corners without letting go', held === frames && round > 6 && still_ < frames * 0.02, `${((held / frames) * 100).toFixed(1)}% held, ${round.toFixed(1)} radians round in six tries, still for ${still_} of ${frames} steps`);
  }

  { // Down from the top, over the edge.
    let [offered, over, down] = [0, 0, 0];
    const EDGES = 16, bad = [];
    for (let i = 0; i < EDGES; i++) {
      const angle = (i / EDGES) * Math.PI * 2 + 0.1;
      const c = make(X, Z, angle, top + 0.1);
      for (let f = 0; f < 900 && !(c.grounded && c.canClimb); f++) c.play(stick(angle, 0, f < 20 ? 0 : 0.6));
      if (!c.canClimb) { bad.push(`${i}: no way over, ${c.state} at ${c.position.toArray().map((v) => v.toFixed(1))}`); continue; }
      offered++;
      c.play(stick(angle, 0, 0, { actionPressed: true }));
      for (let f = 0; f < 150; f++) c.play(stick(angle, 0, 0));
      if (c.rock.active && c.rock.headFirst && c.rock.normal.y < 0.5) over++;
      else bad.push(`${i}: ${c.state} after going over, n.y ${c.rock.normal.y.toFixed(2)}`);
      let since = 0, low = 99;
      for (let f = 0; f < 60 * 60 && since < 60 * 8; f++) {
        // A ledge on the way is crossed, and climbed off again.
        c.play(c.rock.active ? stick(Math.atan2(-c.rock.normal.x, -c.rock.normal.z), 0, -1) : stick(angle, 0, 0.35, { actionPressed: c.canClimb && c.grounded }));
        if (c.position.y < low - 0.05) { low = c.position.y; since = 0; } else since++;
        if (c.grounded && c.position.y < groundHeight(c.position.x, c.position.z) + 0.3) break;
      }
      if (c.grounded && c.position.y < groundHeight(c.position.x, c.position.z) + 0.3) down++;
      else bad.push(`${i}: ${c.state} at ${c.position.toArray().map((v) => v.toFixed(1))} on the way down`);
    }
    check('it climbs over the edge from the top', offered === EDGES && over === EDGES, `${offered} offered, ${over} of ${EDGES} hanging on the face`);
    check('and down to the ground', down === EDGES, `${down} of ${EDGES}${bad.length ? `\n      ${bad.join('\n      ')}` : ''}`);
  }

  { // Letting go and leaping off part way up.
    let [clear, landed, dropped] = [0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + 0.2;
      const c = up(angle, 420);
      if (!c.rock.active) continue;
      const from = c.position.clone();
      const leap = i % 2 === 0;
      for (let f = 0; f < 15; f++) c.play(stick(angle, 0, 0, leap ? { jumpPressed: f === 0 } : { actionPressed: f === 0 }));
      if (leap && !c.rock.active) clear++; if (!leap && !c.rock.active) dropped++;
      for (let f = 0; f < 400 && !c.grounded && !c.onTree && !c.swimmer.active; f++) c.play(stick(angle, 0, leap ? 1 : 0));
      if (c.grounded || c.onTree) landed++;
      if (leap && from.distanceTo(c.position) < 1.5) landed--;
    }
    check('it leaps off and drops off, and lands', clear + dropped === 16 && landed === clear + dropped, `${clear} leaps, ${dropped} drops, ${landed} landed`);
  }

  { // The cliff: up from the grass beside the pool, up out of the water, and back down into it.
    const pool = make(28.6, -26.2, Math.PI / 2, -1);
    for (let f = 0; f < 20; f++) pool.play(stick(Math.PI / 2, 0, 0));
    for (let f = 0; f < 300 && !pool.canClimb; f++) pool.play(stick(Math.PI / 2, 0, 0.7));
    const offered = pool.canClimb && chooseControls(pool, false).top?.label === 'Climb';
    pool.play(stick(Math.PI / 2, 0, 0, { actionPressed: true }));
    const took = pool.rock.active;
    for (let f = 0; f < 1500 && !(pool.grounded && pool.position.y > 2.4); f++) pool.play(stick(Math.PI / 2, 0, 1, { actionPressed: pool.canClimb && !pool.onTree }));
    check('it climbs the cliff out of the pool', offered && took && pool.grounded && pool.position.y > 2.4, `offered ${offered}, ${pool.state} at ${pool.position.toArray().map((v) => v.toFixed(1))}`);
    const c = make(32.4, -26.2, -Math.PI / 2, 3.4);
    for (let f = 0; f < 500 && !(c.grounded && c.canClimb); f++) c.play(stick(-Math.PI / 2, 0, f < 30 ? 0 : 0.6));
    const edge = c.canClimb;
    c.play(stick(-Math.PI / 2, 0, 0, { actionPressed: true }));
    for (let f = 0; f < 100; f++) c.play(stick(-Math.PI / 2, 0, 0));
    for (let f = 0; f < 900 && c.rock.active; f++) c.play(stick(Math.PI / 2, 0, -1));
    for (let f = 0; f < 60; f++) c.play(stick(Math.PI / 2, 0, 0));
    check('and down it into the water', edge && c.swimmer.active, `edge ${edge}, ${c.state} at ${c.position.toArray().map((v) => v.toFixed(1))}`);
  }

  { // Boulders: the large ones can be climbed, and the small ones never catch a jump.
    let [large, over, small, caught] = [0, 0, 0, 0];
    for (const rock of layout.rocks) {
      const big = rock.size[1] >= 2;
      for (let k = 0; k < (big ? 6 : 1); k++) {
        const a = k * 1.05 + 0.3;
        let far = 3;
        for (; far > 0.3 && physics.overlap(at.set(rock.x + Math.sin(a) * far, groundHeight(rock.x + Math.sin(a) * far, rock.z + Math.cos(a) * far) + 0.4, rock.z + Math.cos(a) * far), 0.35, out) === 0;) far -= 0.05;
        const [x, z] = [rock.x + Math.sin(a) * (far + 0.3), rock.z + Math.cos(a) * (far + 0.3)];
        const c = make(x, z, a + Math.PI);
        for (let f = 0; f < 30; f++) c.play(stick(a + Math.PI, 0, 0));
        if (!big) {
          small++;
          for (let f = 0; f < 70; f++) { c.play(stick(a + Math.PI, 0, 1, { jumpPressed: f === 10, jumpHeld: true })); if (c.rock.active) { caught++; break; } }
          continue;
        }
        if (!c.canClimb) continue;
        large++;
        c.play(stick(a + Math.PI, 0, 0, { actionPressed: true }));
        for (let f = 0; f < 600 && !c.grounded; f++) c.play(stick(a + Math.PI, 0, 1));
        if (c.grounded && c.position.y > groundHeight(x, z) + 1) over++;
      }
    }
    check('large boulders can be climbed, small ones stay as they were', large >= 4 && over === large && caught === 0, `${over} of ${large} ways up, ${caught} of ${small} small ones caught a jump`);
  }

  { // A long climb with the stick going anywhere, and leaps, drops and grabs at any moment.
    let seed = 11, held = 0, all = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let run = 0; run < 24; run++) {
      const c = beside(random() * 6.28);
      let [x, y, sprint] = [0, 1, false];
      for (let f = 0; f < 60 * 40; f++) {
        if (f % 45 === 0) { const a = random() * 6.28, push = random() < 0.15 ? 0 : 1; x = Math.sin(a) * push; y = Math.cos(a) * push + (random() < 0.4 ? 0.8 : 0); sprint = random() < 0.4; }
        const away = Math.hypot(c.position.x - X, c.position.z - Z) > 11 || !c.rock.active;
        const yaw = away ? Math.atan2(X - c.position.x, Z - c.position.z) : Math.atan2(-c.rock.normal.x, -c.rock.normal.z);
        const roll = random();
        c.play(stick(yaw, away ? 0 : x, away ? 0.8 : y, { sprint, jumpHeld: true, jumpPressed: roll < (c.rock.active ? 0.001 : 0.02), actionPressed: c.rock.active ? roll > 0.9994 : c.canClimb && roll > 0.8 }));
        all++; if (c.rock.active) held++;
      }
    }
    check('a long climb at random never falls through', worst.lost === 0 && held > all * 0.5, `${worst.lost} times inside, on the rock ${((held / all) * 100).toFixed(0)}% of ${(all * DT / 60).toFixed(0)} minutes`);
  }

  check('nothing snaps', worst.step < 0.12 && worst.turn < 0.3, `at most ${worst.step.toFixed(3)} m (${worst.stepIn}) and ${worst.turn.toFixed(3)} radians in a step (${worst.turnIn})`);
  check('the body stays out of the rock and close to it', worst.deep < 0.06 && worst.away < 0.5, `${(worst.deep * 100).toFixed(1)} cm in at most (${worst.deepIn}), ${(worst.away * 100).toFixed(0)} cm off (${worst.awayIn})`);
  check('it is quick to work out', worst.time / worst.steps < 1.5, `${(worst.time / worst.steps).toFixed(3)} ms a step`);
} catch (error) {
  console.error(error);
  failures++;
}
await vite.close();
process.exit(failures ? 1 : 0);
