/**
 * Checks hanging under branches without a browser: beneath every branch from the trunk and from on
 * top, along it, round it, back up, letting go, and at random. Runs as part of: npm run check:movement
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
  const { Limb, limbPoint } = await load('/src/world/limb.ts');
  const { LimbIndex } = await load('/src/world/limbIndex.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { createVines } = await load('/src/world/vine.ts');
  const { River } = await load('/src/world/river.ts');
  const { chooseControls } = await load('/src/input/controls.ts');
  const { climbingConfig } = await load('/src/data/climbing.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const { junctions } = index;
  const all = junctions.length, DT = 1 / 60, UP = new Vector3(0, 1, 0);
  const still = { x: 0, z: 0, sprint: false, jumpHeld: false, jumpPressed: false, actionPressed: false, crouchPressed: false, stickX: 0, stickY: 0, viewYaw: 0 };
  const stick = (yaw, x, y, more) => ({ ...still, stickX: x, stickY: y, viewYaw: yaw, x: Math.sin(yaw) * y - Math.cos(yaw) * x, z: Math.cos(yaw) * y + Math.sin(yaw) * x, ...more });
  const make = (p) => new CharacterMovement(physics, p, index, createVines(layout.vines, limbs), new River());
  const worst = { step: 0, turn: 0, stepAt: '', turnAt: '', inside: 9, insideAt: '' };
  /** One step, noting how far it moved and turned while it was hanging or on its way. */
  const step = (c, intent) => {
    const place = c.root.clone(), turn = c.attitude.clone(), was = c.under.active, before = c.state;
    c.step(intent, DT);
    if (!was && !c.under.active) return;
    const where = `${before}>${c.state} ${c.under.limb?.data.name ?? ''} ${c.under.move?.kind ?? ''} ${c.root.toArray().map((v) => v.toFixed(2))}`;
    const [far, round] = [c.root.distanceTo(place), c.attitude.angleTo(turn)];
    if (far > worst.step) { worst.step = far; worst.stepAt = where; }
    if (round > worst.turn) { worst.turn = round; worst.turnAt = where; }
    if (!c.under.active) return;
    for (const limb of index.near(c.under.centre)) {
      const gap = limb.gap(c.under.centre);
      if (gap < worst.inside) { worst.inside = gap; worst.insideAt = where; }
    }
  };
  const run = (c, seconds, intent, until) => {
    for (let i = 0; i < seconds / DT; i++) {
      step(c, typeof intent === 'function' ? intent(c, i) : intent);
      if (until?.(c)) return true;
    }
    return !until;
  };
  const outYaw = ({ out }) => Math.atan2(out.x, out.z);
  /** Clinging to the trunk straight below a branch. */
  const beneath = (junction, turn = 0, below = 1.5) => {
    const { trunk, out, top } = junction, a = outYaw(junction) + turn;
    const here = trunk.at(trunk.nearest(top.clone().setY(top.y - below)), limbPoint());
    const at = here.centre.clone().add(new Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(here.radius + 0.35));
    const c = make(at.clone().setY(at.y - climbingConfig.bodyHeight));
    c.climber.climbFrom(trunk, at, new Vector3(), new Quaternion().setFromAxisAngle(UP, a + Math.PI), 0);
    run(c, 0.8, stick(a + Math.PI, 0, 0));
    return c;
  };
  const upTrunk = (c) => stick(Math.atan2(-c.climber.normal.x, -c.climber.normal.z), 0, 1);
  /** Hanging in the middle of a branch, put there by the real move from on top of it. */
  const hung = (junction, share = 0.5, facing = 1) => {
    const { branch, exit } = junction, c = make(junction.top.clone());
    const along = exit + 0.35 + (branch.climbEnd - exit - 0.55) * share;
    if (!c.under.fromTop(branch, junction, along, facing, 0)) return null;
    c.under.move.at(0, c.under); c.attitude.copy(c.under.attitude); c.root.copy(c.under.centre).addScaledVector(UP.clone().applyQuaternion(c.attitude), -climbingConfig.bodyHeight);
    run(c, 1.3, still);
    return c.under.phase === 'hold' ? c : null;
  };
  const along = (c, push = 1, more) => stick(c.under.yaw, 0, push, more);
  const across = (c, way, more) => stick(c.under.yaw, way, 0, more);

  const from = { trunk: 0, tip: 0, back: 0 }, missed = [];
  for (const junction of junctions) { // Up the trunk, out to the tip with the stick simply held, round, and back onto the trunk.
    const c = beneath(junction), held = stick(outYaw(junction) + Math.PI, 0, 1);
    if (!run(c, 5, (now) => (now.climber.active ? upTrunk(now) : held), (now) => now.under.active)) { missed.push(`${junction.branch.data.name} (${c.state})`); continue; }
    from.trunk++;
    run(c, 16, held);
    const end = junction.branch.climbEnd;
    if (c.under.active && end - c.under.along < 0.35) from.tip++;
    else missed.push(`${junction.branch.data.name} stopped ${(end - c.under.along).toFixed(2)} short`);
    run(c, 0.3, still);
    const home = stick(outYaw(junction) + Math.PI, 0, 1);
    if (run(c, 24, home, (now) => now.climber.active)) { run(c, 1, still); if (c.climber.phase === 'hold') from.back++; } else missed.push(`${junction.branch.data.name} not back, ${c.under.along?.toFixed(2)}`);
  }
  check('climbing up beneath a branch goes on under it', from.trunk === all, `${from.trunk} of ${all}${from.trunk < all ? `: ${missed.slice(0, 9).join(', ')}` : ''}`);
  check('the held stick carries on to the tip', from.tip === all, `${from.tip} of ${all}${from.tip < all ? `: ${missed.slice(0, 9).join(', ')}` : ''}`);
  check('it turns round and climbs back onto the trunk', from.back === all, `${from.back} of ${all}${from.back < all ? `: ${missed.slice(0, 9).join(', ')}` : ''}`);

  { // From on top with Crouch then the lower button, and back up with the main one.
    let under = 0, label = 0, up = 0, tries = 0; const not = [];
    for (const junction of junctions) for (const [share, facing] of [[0.35, 1], [0.6, 1], [0.6, -1]]) {
      tries++;
      const c = make(junction.top.clone()), b = c.branch;
      b.enter(junction.branch); b.phase = 'hold'; b.facing = facing;
      b.along = b.clearPlace(junction.exit + 0.35 + (junction.branch.climbEnd - junction.exit - 0.55) * share, facing); b.poseAt(b.along, facing, b);
      run(c, 0.3, still);
      step(c, { ...still, crouchPressed: true }); run(c, 0.2, still);
      if (chooseControls(c, false).low?.label === 'Under') label++;
      step(c, { ...still, actionPressed: true });
      if (!run(c, 1.6, still, (now) => now.under.phase === 'hold')) { not.push(`${junction.branch.data.name} ${share} down`); continue; }
      under++;
      run(c, 0.3, still);
      step(c, { ...still, jumpPressed: true });
      if (run(c, 1.6, still, (now) => now.branch.phase === 'hold')) up++; else not.push(`${junction.branch.data.name} ${share} up`);
    }
    check('swings under from on top', under === tries && label === tries, `${under} of ${tries}, ${label} offered${not.length ? `; ${not.join(', ')}` : ''}`);
    check('pulls up onto the branch again', up === under, `${up} of ${under}`);
  }
  { // Round either side and over the top.
    let over = 0, tries = 0; const not = [];
    for (const junction of junctions) for (const way of [1, -1]) {
      const c = hung(junction);
      if (!c) continue;
      tries++;
      if (run(c, 5, (now) => (now.under.active ? across(now, way) : still), (now) => now.branch.phase === 'hold')) over++;
      else not.push(`${junction.branch.data.name} ${way} at ${c.under.round.toFixed(2)}`);
    }
    check('goes round the side and up on top', over / tries > 0.9, `${over} of ${tries}${not.length ? `; blocked: ${not.join(', ')}` : ''}`);
  }
  { // Letting go: always comes down, sometimes onto a branch below or a vine.
    let landed = 0, onto = 0, tries = 0;
    const down = (now) => now.grounded || now.onTree || now.swimmer.active || now.swinger.active;
    for (const junction of junctions) for (const share of [0.2, 0.5, 0.9]) {
      const c = hung(junction, share);
      if (!c) continue;
      tries++;
      step(c, { ...still, actionPressed: true });
      if (c.under.active) continue;
      let on = false;
      run(c, 8, still, (now) => { on ||= now.branch.active; return down(now); });
      if (down(c)) landed++;
      if (on) onto++;
      const upright = new Vector3(0, 1, 0).applyQuaternion(c.attitude).y;
      if (c.grounded && upright < 0.9) landed--;
    }
    check('lets go, turns feet down and lands', landed === tries && onto > 2, `${landed} of ${tries}, ${onto} onto a branch below`);
  }
  { // Twelve minutes of frantic play.
    let seed = 71, lost = 0, below = 0, c = null; const seen = new Set(), steps = 12 * 3600;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let now = [0, 0, {}];
    for (let i = 0; i < steps; i++) {
      if (!c || c.grounded || c.swimmer.active || i % 1800 === 0) c = hung(junctions[Math.floor(random() * all)], random(), random() < 0.5 ? 1 : -1) ?? c;
      if (i % 40 === 0) now = [random() * 2 - 1, random() * 2 - 1, { sprint: random() < 0.4 }];
      const press = i % 40 === 0 ? { jumpPressed: random() < 0.12, actionPressed: random() < 0.08, crouchPressed: random() < 0.2 } : {};
      step(c, stick(c.yaw, now[0], now[1], { ...now[2], ...press }));
      if (c.under.active) below++;
      if (c.under.active || c.branch.move?.kind === 'swingUp') seen.add((c.under.move ?? c.branch.move)?.kind ?? c.state);
      if (!Number.isFinite(c.position.x + c.attitude.w) || c.position.y < -4) { lost++; c = null; }
    }
    check('random play never gets lost', lost === 0 && seen.size >= 5, `${lost} times, ${((below / steps) * 100).toFixed(0)}% of 12 minutes underneath, saw ${[...seen].join(' ')}`);
  }
  check('nothing snaps', worst.step < 0.16 && worst.turn < 0.2, `at most ${worst.step.toFixed(3)} m (${worst.stepAt}) and ${worst.turn.toFixed(3)} radians (${worst.turnAt}) in a step`);
  check('the body stays out of the bark', worst.inside > 0.1, `never nearer than ${worst.inside.toFixed(3)} m (${worst.insideAt})`);
  console.log(failures ? `\n${failures} failed` : '\nAll checks under branches passed');
} finally {
  await vite.close();
}
process.exit(failures ? 1 : 0);
