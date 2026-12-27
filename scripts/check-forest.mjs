/**
 * Checks the forest without a browser: that nothing solid stands on a trail or in the open,
 * that what is drawn is what is solid, and that a great tree can be run into from every side
 * without sticking or getting inside. Runs as part of: npm run check:movement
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
  const { createLayout, groundHeight, nearCrag } = await load('/src/world/layout.ts');
  const { fromTrail } = await load('/src/world/forest.ts');
  const { giantRadius } = await load('/src/world/giant.ts');
  const { SLIM } = await load('/src/world/slim.ts');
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
  const vines = createVines(layout.vines, limbs);
  const DT = 1 / 60;
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const near = layout.giants.filter(({ x, z }) => Math.hypot(x, z) < 52);

  { // Trails stay open.
    const gap = Math.min(...layout.giants.map(({ x, z, radius }) => fromTrail(x, z) - radius * 1.94), ...layout.trees.map(({ x, z, scale }) => fromTrail(x, z) - SLIM.radius * scale));
    check('great trees leave room on the trails', Math.min(...layout.giants.map(({ x, z, radius }) => fromTrail(x, z) - radius * 1.94)) > 0.8, `least gap to any trunk ${gap.toFixed(2)} m`);
    const same = JSON.stringify(createLayout()) === JSON.stringify(layout);
    check('the same forest every time', same, `${layout.giants.length} great trees, ${layout.trees.length} slender`);
  }

  { // Solid where drawn. A ball flown at the trunk meets the bark that is seen, or a little before in the folds of the foot.
    let [early, late] = [0, 0];
    const worst = {};
    for (const { x, y, z, radius, tall, yaw } of near) {
      for (const up of [0.6, 1.5, 3, 6, 12, 20]) {
        for (let k = 0; k < 12; k++) {
          const angle = k * 0.52;
          const from = new Vector3(x + Math.sin(angle) * 6, y + up * tall, z + Math.cos(angle) * 6);
          const hit = physics.castSphere(from, new Vector3(-Math.sin(angle), 0, -Math.cos(angle)), 0.02, 6);
          if (hit === null) { late = 9; continue; }
          if (Math.hypot(from.x - x, from.z - z) - hit > radius * 2.2) continue; // Another tree was in the way.
          if (from.y - groundHeight(from.x - Math.sin(angle) * hit, from.z - Math.cos(angle) * hit) < 0.1) continue; // So was a rise in the ground.
          const off = 6 - hit - 0.02 - giantRadius(angle - yaw, up) * radius;
          worst[up] = [Math.max(worst[up]?.[0] ?? 0, off), Math.max(worst[up]?.[1] ?? 0, -off)];
          early = Math.max(early, off);
          late = Math.max(late, -off);
        }
      }
    }
    if (process.argv.includes('--detail')) console.log(worst);
    check('great trees are solid where they are drawn', early < 0.2 && late < 0.12, `at most ${early.toFixed(2)} m outside the bark, ${late.toFixed(2)} m inside`);
  }

  { // Run, sprint and jump at them from all round, then away. A jump may catch the bark, and Climb lets go again.
    let [stuck, inside, lost, tries] = [0, 0, 0, 0];
    const normal = new Vector3();
    const [body, deepest] = [new Vector3(), { depth: 0 }];
    for (const { x, z, radius } of near.slice(0, 16)) {
      for (let k = 0; k < 6; k++) {
        const angle = k * 1.05 + x;
        const [sx, sz] = [x + Math.sin(angle) * (radius * 2 + 2.2), z + Math.cos(angle) * (radius * 2 + 2.2)];
        if (nearCrag(sx, sz)) continue; // There is no running away through rock.
        const character = new CharacterMovement(physics, new Vector3(sx, groundHeight(sx, sz) + 0.3, sz), index, vines, new River());
        tries++;
        for (let i = 0; i < 300; i++) {
          // Straight at it, along it, then directly away.
          const turn = i < 90 ? Math.PI : i < 150 ? Math.PI / 2 : 0;
          const yaw = angle + turn;
          character.step({ ...still, x: Math.sin(yaw), z: Math.cos(yaw), stickY: 1, viewYaw: yaw, sprint: k % 2 === 0, jumpPressed: i === 60 || i === 80, jumpHeld: i >= 60 && i < 95, actionPressed: i >= 150 && (character.climber.phase === 'hold' || character.rock.phase === 'hold') }, DT);
          body.copy(character.position).setY(character.position.y + 0.3);
          const depth = character.climber.active ? 0 : physics.overlap(body, 0.12, normal);
          if (depth > 0.16) inside++;
          deepest.depth = Math.max(deepest.depth, depth);
          if (character.position.y < groundHeight(character.position.x, character.position.z) - 0.4) lost++;
        }
        if (Math.hypot(character.position.x - x, character.position.z - z) < radius * 2 + 0.6) stuck++;
      }
    }
    check('great trees can be run into and left again', stuck === 0, `${tries} tries, stuck ${stuck} times`);
    check('never inside bark or under the ground', inside === 0 && lost === 0, `deepest ${deepest.depth.toFixed(3)} m, ${inside} steps inside, ${lost} below`);
  }

  { // The new fallen trunks can be stood on and run along.
    let failed = 0;
    const logs = layout.logs.slice(2).filter((log) => !log.pitch);
    for (const { position: [x, y, z], radius, length, yaw } of logs) {
      const character = new CharacterMovement(physics, new Vector3(x - Math.cos(yaw) * length * 0.35, y + radius + 0.2, z + Math.sin(yaw) * length * 0.35), index, vines, new River());
      const along = Math.atan2(Math.cos(yaw), -Math.sin(yaw));
      let highest = -9;
      for (let i = 0; i < 90; i++) {
        character.step({ ...still, ...(i > 30 ? { x: Math.sin(along) * 0.5, z: Math.cos(along) * 0.5, stickY: 0.5 } : {}), viewYaw: along }, DT);
        if (i === 60) highest = character.position.y;
      }
      if (Math.abs(highest - y - radius) > 0.12) { failed++; console.log(`      at ${x}, ${z}: ${(highest - y - radius).toFixed(2)} m off its top`); }
    }
    check('fallen trunks hold the creature up', failed === 0, `${logs.length} trunks, ${failed} failed`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} forest checks FAILED` : '\nAll forest checks passed');
process.exit(failures ? 1 : 0);
