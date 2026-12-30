/**
 * Checks the land beyond the first wood without a browser: that it is the same however it is
 * reached, that it can be crossed at a sprint without falling through or being stopped at a join,
 * that its trees can be climbed, and that making it costs little in any one frame.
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
  const { Vector3 } = await load('three');
  const { createLayout, groundHeight } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { CharacterMovement } = await load('/src/character/characterMovement.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { River } = await load('/src/world/river.ts');
  const { Wilds, fromPath } = await load('/src/world/wild.ts');
  const { lakeAt } = await load('/src/world/lake.ts');
  const { solidLayer } = await load('/src/world/solid.ts');
  const { Stream } = await load('/src/world/stream.ts');
  const { worldConfig } = await load('/src/data/world.ts');
  const { movementConfig } = await load('/src/data/movement.ts');
  const { createGroundGeometry, createPieceGeometry } = await load('/src/world/geometry.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const wilds = new Wilds(layout);
  const vines = [];
  const solid = solidLayer(wilds, physics, index, stems, vines);
  const stream = new Stream([solid]);
  const DT = 1 / 60;
  const EDGE = movementConfig.worldRadius;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const firstCount = [stems.trees.length, stems.giants.length, index.cells.size, physics.world.colliders.len(), vines.length, index.junctions.length];

  { // The same whichever way it is come upon, and nothing standing in anything else.
    const whole = wilds.within(80, 80, 240, 240);
    const other = new Wilds(layout);
    const parts = { giants: [], trees: [], rocks: [], logs: [], climbers: [], sunken: [] };
    for (let iz = 5; iz >= 2; iz--) for (let ix = 2; ix < 6; ix++) for (const [name, list] of Object.entries(other.within(ix * 40, iz * 40, ix * 40 + 40, iz * 40 + 40))) parts[name].push(...list);
    const sorted = (things) => JSON.stringify(Object.entries(things).sort().map(([, list]) => list.map((thing) => JSON.stringify(thing)).sort()));
    check('the same land however it is reached', sorted(whole) === sorted(parts), `${whole.giants.length} great trees, ${whole.trees.length} slender, ${whole.rocks.length} rocks and ${whole.logs.length} fallen in 160 m square`);
    const { giants, trees } = wilds.within(-EDGE, -EDGE, EDGE, EDGE);
    let [close, blocked] = [Infinity, Infinity];
    for (const tree of trees) for (const giant of giants) close = Math.min(close, Math.hypot(tree.x - giant.x, tree.z - giant.z) - giant.radius * 1.94);
    for (const giant of giants) blocked = Math.min(blocked, fromPath(giant.x, giant.z) - giant.radius * 1.9);
    check('no tree grows through another, or on a path', close > 0.3 && blocked > 0.8, `least gap ${close.toFixed(2)} m, to a path ${blocked.toFixed(2)} m, ${giants.length + trees.length} trees in all`);
  }

  { // Joins and slopes.
    let [gap, steep] = [0, 0];
    const points = (geometry) => {
      const at = geometry.getAttribute('position');
      return new Map(Array.from({ length: at.count }, (_, i) => [`${at.getX(i)},${at.getZ(i)}`, at.getY(i)]));
    };
    const [home, beside, next] = [points(createGroundGeometry()), points(createPieceGeometry(2, 0)), points(createPieceGeometry(3, 0))];
    let shared = 0;
    for (const [one, two] of [[home, beside], [beside, next]]) for (const [key, y] of two) if (one.has(key)) { shared++; gap = Math.max(gap, Math.abs(one.get(key) - y)); }
    for (let x = -EDGE; x < EDGE; x += 3.1) for (let z = -EDGE; z < EDGE; z += 3.3) if (Math.max(Math.abs(x), Math.abs(z)) > 80 && !lakeAt(x, z, 1)) steep = Math.max(steep, Math.hypot(groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5)));
    check('the ground meets at every join', shared === 62 && gap === 0, `${shared} shared points, at most ${gap} m apart`);
    check('hills can be walked up', Math.atan(steep) < movementConfig.slope.maxAngle, `steepest ${((Math.atan(steep) * 180) / Math.PI).toFixed(0)} degrees`);
  }

  { // Sprints out to the edge and round, the way it is played: pieces are made a little in each frame.
    const character = new CharacterMovement(physics, new Vector3(46, groundHeight(46, 46) + 0.3, 46), index, [], new River());
    stream.finish(46, 46);
    const route = [[90, 90], [200, 140], [330, 300], [325, 350], [220, 400], [80, 460], [-100, 400], [-200, 250], [-90, 60]];
    let [low, steps, longest, most, late, hops] = [9, 0, 0, 0, 0, 0];
    for (const [x, z] of route) {
      let [since, jump, turn] = [0, 0, 0];
      let from = character.position.clone();
      for (let i = 0; i < 3000 && Math.hypot(x - character.position.x, z - character.position.z) > 4; i++) {
        const { position } = character;
        const straight = Math.atan2(x - position.x, z - position.z);
        // Looks ahead and goes round what is in the way, as a player would. Hops if that fails.
        if (i % 6 === 0) {
          const eye = position.clone().setY(position.y + 0.55);
          let best = -1;
          for (const aside of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.5, -1.5]) {
            const way = straight + aside;
            const room = physics.castSphere(eye, new Vector3(Math.sin(way), 0.12, Math.cos(way)).normalize(), 0.3, 6) ?? 6;
            if (room * Math.cos(aside * 0.6) > best + 0.01) { best = room * Math.cos(aside * 0.6); turn = aside; }
          }
        }
        if (i % 60 === 59) {
          if (position.distanceTo(from) < 1.2) { since = 45; jump = 20; hops++; }
          from = position.clone();
        }
        const yaw = straight + (since-- > 0 ? 1.6 : turn);
        const holding = character.climber.phase === 'hold' || character.rock.phase === 'hold';
        const before = stream.count(solid);
        stream.ensure(solid, position.x, position.z, worldConfig.reach.sure);
        if (stream.count(solid) > before) late++;
        stream.update(position.x, position.z, worldConfig.budget);
        character.step({ ...still, x: Math.sin(yaw), z: Math.cos(yaw), stickY: 1, sprint: true, viewYaw: yaw, jumpPressed: jump === 20, jumpHeld: jump-- > 0, actionPressed: holding }, DT);
        low = Math.min(low, position.y - groundHeight(position.x, position.z));
        most = Math.max(most, physics.world.colliders.len());
        steps++;
      }
      if (Math.hypot(x - character.position.x, z - character.position.z) > 4) console.log(`      ${character.state} at ${character.position.x.toFixed(1)}, ${character.position.z.toFixed(1)} on the way to ${x}, ${z}`);
      longest = Math.max(longest, Math.hypot(x - character.position.x, z - character.position.z));
    }
    check('a sprint of 1.6 km reaches every mark', longest <= 4, `${(steps * DT).toFixed(0)} s, ${hops} hops, furthest left ${longest.toFixed(1)} m`);
    check('never under the ground', low > -0.35, `lowest ${low.toFixed(2)} m`);
    check('the ground is always there in time', late === 0, `${late} pieces made in a hurry`);
    check('what is left behind is put away', most < 9000, `at most ${most} solid shapes at once`);
  }

  { // Top speed takes a long clear run. Built up to smoothly, and stopped from.
    const [x, z, yaw] = [120, 120, 4.29];
    stream.finish(x, z);
    const character = new CharacterMovement(physics, new Vector3(x, groundHeight(x, z) + 0.4, z), index, [], new River());
    character.yaw = yaw;
    let [last, step, reached, off, late] = [0, 0, 0, 0, 0];
    const go = (more = {}) => {
      const before = stream.count(solid);
      stream.ensure(solid, character.position.x, character.position.z, worldConfig.reach.sure);
      if (stream.count(solid) > before) late++;
      stream.update(character.position.x, character.position.z, worldConfig.budget);
      character.step({ ...still, x: Math.sin(yaw), z: Math.cos(yaw), stickY: 1, sprint: true, viewYaw: yaw, ...more }, DT);
      step = Math.max(step, Math.abs(character.horizontalSpeed - last));
      last = character.horizontalSpeed;
    };
    for (let i = 1; i <= 420; i++) {
      go();
      if (!reached && last > movementConfig.speed.bolt * 0.95) reached = i * DT;
      if (last > 9 && !character.grounded) off++;
    }
    check('top speed reached on a long run', reached > 3.5 && reached < 6 && off === 0, `${last.toFixed(1)} m/s, 95% after ${reached.toFixed(1)} s, ${off} steps off the ground, ${late} pieces late`);
    check('top speed builds smoothly', step < 0.26 && late === 0, `largest step ${step.toFixed(3)} m/s`);
    const from = character.position.clone();
    let steps = 0;
    while (character.horizontalSpeed > 0 && steps++ < 300) go({ x: 0, z: 0, stickY: 0, sprint: false });
    const far = character.position.distanceTo(from);
    check('top speed comes to a stop', steps * DT < 3.2 && far < 22, `${(steps * DT).toFixed(1)} s, ${far.toFixed(1)} m`);
  }

  { // Each is made in short steps. The quickest of three goes leaves out whatever else the computer was doing.
    let [worst, whole] = [0, 0];
    for (let n = 0; n < 8; n++) {
      const quickest = [];
      for (let go = 0; go < 3; go++) {
        const work = solid.build(-9 + n, -8);
        for (let step = 0; ; step++) {
          const began = performance.now();
          const { done, value } = work.next();
          quickest[step] = Math.min(quickest[step] ?? Infinity, performance.now() - began);
          if (done) { value(); break; }
        }
      }
      worst = Math.max(worst, ...quickest);
      whole += quickest.reduce((sum, took) => sum + took, 0) / 8;
    }
    check('making it is spread out', worst < 12, `${whole.toFixed(0)} ms for a piece, the longest step ${worst.toFixed(1)} ms`);
  }

  { // Great and slender trees far out can be climbed from the ground.
    let [tries, climbed] = [0, 0];
    for (const [cx, cz] of [[200, -180], [-320, 90], [90, 330]]) {
      const things = wilds.within(cx - 20, cz - 20, cx + 20, cz + 20);
      stream.finish(cx, cz);
      for (const tree of [...things.giants.slice(0, 4).map((giant) => ({ ...giant, wide: giant.radius * 2 })), ...things.trees.slice(0, 4).map((one) => ({ ...one, wide: 0.4 }))]) {
        // From the side with most room.
        let best = null;
        for (let k = 0; k < 8; k++) {
          const angle = k * 0.785;
          const from = new Vector3(tree.x + Math.sin(angle) * (tree.wide + 1.2), 0, tree.z + Math.cos(angle) * (tree.wide + 1.2));
          from.y = groundHeight(from.x, from.z) + 0.35;
          const room = physics.castSphere(from, new Vector3(-Math.sin(angle), 0, -Math.cos(angle)), 0.25, 1) ?? 1;
          if (physics.overlap(from, 0.3, new Vector3()) === 0 && (!best || room > best.room)) best = { from, angle, room };
        }
        if (!best) continue;
        tries++;
        const character = new CharacterMovement(physics, best.from, index, [], new River());
        const yaw = best.angle + Math.PI;
        let top = 0;
        for (let i = 0; i < 600; i++) {
          character.step({ ...still, x: Math.sin(yaw), z: Math.cos(yaw), stickY: 1, viewYaw: yaw, actionPressed: i > 20 && i % 30 === 0 && !character.climber.active }, DT);
          if (character.climber.active) top = Math.max(top, character.position.y - tree.y);
        }
        if (top > 2.5) climbed++;
        else console.log(`      at ${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}: only ${top.toFixed(1)} m up`);
      }
    }
    check('trees far out can be climbed', climbed === tries && tries > 15, `${climbed} of ${tries}`);
  }

  { // Back home, everything is as it was.
    stream.finish(0, 0);
    for (let i = 0; i < 200; i++) stream.update(0, 0, 1);
    stream.finish(0, 0);
    const now = [stems.trees.length, stems.giants.length, index.cells.size, physics.world.colliders.len(), vines.length, index.junctions.length];
    solid.reach = -1;
    stream.again();
    for (let i = 0; i < 200; i++) stream.update(0, 0, 1);
    const bare = [stems.trees.length, stems.giants.length, index.cells.size, physics.world.colliders.len(), vines.length, index.junctions.length];
    check('nothing is left lying about', JSON.stringify(bare) === JSON.stringify(firstCount), `${firstCount} at first, ${now} at home again, ${bare} with the rest put away`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} world checks FAILED` : '\nAll world checks passed');
process.exit(failures ? 1 : 0);
