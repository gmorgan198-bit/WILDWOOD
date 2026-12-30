/**
 * Checks that the creature is put back where it was without a browser: that what is remembered is
 * read back safely, that there is always room to stand, even where something new has been put, and
 * that the lights that lead home come and go when they should. Runs as part of: npm run check:movement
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
  const { Wilds } = await load('/src/world/wild.ts');
  const { solidLayer } = await load('/src/world/solid.ts');
  const { Stream } = await load('/src/world/stream.ts');
  const { findRoom } = await load('/src/world/room.ts');
  const { WayHome } = await load('/src/world/wayHome.ts');
  const { loadPlace, savePlace } = await load('/src/core/place.ts');
  const { homeConfig } = await load('/src/data/home.ts');
  const DT = 1 / 60;

  { // What is kept on the device.
    const kept = new Map();
    globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
    const none = loadPlace(500);
    const place = { x: 210.5, y: 3.25, z: -80, yaw: 1.5 };
    savePlace(place);
    const same = JSON.stringify(loadPlace(500)) === JSON.stringify(place);
    const [key] = kept.keys();
    const bad = ['', '{', 'null', '7', '{"x":1}', '{"x":"1","y":0,"z":0,"yaw":0}', '{"x":1e999,"y":0,"z":0,"yaw":0}', '{"x":900,"y":0,"z":0,"yaw":0}'].filter((text) => { kept.set(key, text); return loadPlace(500) !== null; });
    globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    savePlace(place);
    check('a place is remembered, and nonsense is not', none === null && same && bad.length === 0 && loadPlace(500) === null, `${bad.length} of 8 bad notes believed`);
  }

  { // Room to stand, whatever is there now.
    const layout = createLayout();
    const limbs = layout.limbs.map((data) => new Limb(data));
    const stems = createStems(layout);
    const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
    const physics = await PhysicsWorld.create(layout, limbs, stems);
    const wilds = new Wilds(layout);
    const stream = new Stream([solidLayer(wilds, physics, index, stems, [])]);
    const c = new CharacterMovement(physics, new Vector3(0, groundHeight(0, 0) + 0.1, 0), index, [], new River());
    const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
    let [tried, stood, furthest, moved] = [0, 0, 0, 0];
    const stand = (x, y, z) => {
      const place = findRoom(physics, { x, y, z, yaw: 1 });
      furthest = Math.max(furthest, Math.hypot(place.x - x, place.z - z));
      c.moveTo(place.x, place.y + 0.02, place.z, place.yaw);
      for (let i = 0; i < 90; i++) c.step(still, DT);
      tried++;
      const slid = Math.hypot(c.position.x - place.x, c.position.z - place.z);
      if (c.free && slid < 0.8 && Math.abs(c.position.y - place.y) < 0.6) stood++;
      else console.log(`      ${c.state} at ${c.position.x.toFixed(1)}, ${c.position.y.toFixed(1)}, ${c.position.z.toFixed(1)}, put at ${place.x.toFixed(1)}, ${place.y.toFixed(1)}, ${place.z.toFixed(1)}`);
      moved = Math.max(moved, slid);
    };
    for (const [x, z] of [[0, 0], [-30, -8], [150, 90], [-190, -60], [60, 190], [-12, -200], [330, 300]]) {
      stream.finish(x, z);
      for (let i = 0; i < 12; i++) stand(x + Math.sin(i * 2.4) * i * 1.4, groundHeight(x + Math.sin(i * 2.4) * i * 1.4, z + Math.cos(i * 2.4) * i * 1.4), z + Math.cos(i * 2.4) * i * 1.4);
      // In the middle of whatever is solid there.
      const things = wilds.within(x - 20, z - 20, x + 20, z + 20);
      for (const thing of [...things.giants.slice(0, 2), ...things.trees.slice(0, 2), ...things.rocks.slice(0, 5)]) stand(thing.x, groundHeight(thing.x, thing.z), thing.z);
    }
    // Where a lake has come since it was saved.
    stream.finish(-190, 0);
    const beached = findRoom(physics, { x: -188, y: 0, z: 4, yaw: 1 });
    c.moveTo(beached.x, beached.y + 0.02, beached.z, beached.yaw);
    for (let i = 0; i < 90; i++) c.step(still, DT);
    const ashore = Math.hypot(beached.x + 188, beached.z - 4);
    check('put down on the shore, not in a lake', c.free && ashore > 15 && ashore < 42, `${ashore.toFixed(0)} m away, ${c.state}`);
    check('there is always room to stand', stood === tried && furthest < 6, `${stood} of ${tried}, at most ${furthest.toFixed(1)} m aside, slid ${moved.toFixed(2)} m`);
  }

  { // The lights.
    const way = new WayHome();
    const run = (seconds, x, z, vx, vz, on = true) => { for (let i = 0; i < seconds * 60; i++) way.update(x, z, vx, vz, DT, on); return way.shown; };
    const { far, near } = homeConfig;
    const close = run(20, 0, far - 5, 0, 0);
    const running = run(20, 0, 200, 3, 0);
    const resting = run(6, 0, 200, 0, 0);
    const homeward = run(20, 0, 150, 0.5, -6);
    const wrong = run(8, 0, 150, 0, 6);
    run(8, 0, 200, 0, 0);
    const there = run(5, 0, near - 2, 0, -5);
    const off = run(20, 0, 200, 0, 0, false);
    check('lights come to a resting creature and lead it home', resting > 0.8 && homeward > 0.95, `${resting.toFixed(2)} after 6 s, ${homeward.toFixed(2)} on the way`);
    check('and are gone at any other time', close === 0 && running === 0 && wrong < 0.01 && there < 0.01 && off === 0, `near ${close}, running ${running}, away ${wrong.toFixed(3)}, home ${there.toFixed(3)}, off ${off}`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} home checks FAILED` : '\nAll home checks passed');
process.exit(failures ? 1 : 0);
