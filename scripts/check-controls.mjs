/**
 * Checks without a browser that every situation offers the right buttons, and that
 * pressing each one does what its label says. Runs as part of: npm run check:movement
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
  const { River } = await load('/src/world/river.ts');
  const { RIVER, LOWER } = await load('/src/data/river.ts');
  const { chooseControls } = await load('/src/input/controls.ts');
  const { icons } = await load('/src/ui/icons.ts');
  const layout = createLayout();
  const limbs = layout.limbs.map((data) => new Limb(data));
  const stems = createStems(layout);
  const index = new LimbIndex([...limbs, ...stems.trees, ...stems.giants]);
  const physics = await PhysicsWorld.create(layout, limbs, stems);
  const vines = createVines(layout.vines, limbs);
  const DT = 1 / 60;

  /** Plays as a thumb would: only through the buttons on offer. */
  const play = (c, seconds, { yaw = c.yaw, push = 0, run = false, press = null, until } = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const offer = press && chooseControls(c, false)[press];
      const holding = (command) => offer?.command === command;
      c.step({
        x: Math.sin(yaw) * push, z: Math.cos(yaw) * push, stickX: 0, stickY: push, viewYaw: yaw, sprint: run,
        jumpHeld: holding('jump'), jumpPressed: i === 0 && holding('jump'),
        foldPressed: i === 0 && holding('fold'),
        actionHeld: holding('action'), actionPressed: i === 0 && holding('action'),
        crouchHeld: holding('crouch'), crouchPressed: i === 0 && holding('crouch'),
      }, DT);
      if (until?.()) break;
    }
    return c;
  };
  const make = (x, y, z, yaw = 0) => { const c = new CharacterMovement(physics, new Vector3(x, y, z), index, vines, new River()); c.yaw = yaw; return play(c, 1.5); };
  const told = (c, pushable = false) => { const { main, low, top } = chooseControls(c, pushable); return [main, low, top].map((b) => (b ? `${b.label}${b.on ? '*' : ''}` : '-')).join(' / '); };
  const offers = (name, c, wanted, pushable) => check(`${name}: ${wanted}`, told(c, pushable) === wanted, told(c, pushable));
  const does = (name, ok, c) => check(name, ok, c.state);

  const ground = () => make(0, 0.5, 0);
  const oak = limbs.find((limb) => limb.data.name === 'Oak');
  const byTrunk = () => { const { centre, radius } = oak.samples[2]; return make(centre.x + radius + 0.45, centre.y + 1, centre.z, -Math.PI / 2); };
  const onTrunk = () => play(play(byTrunk(), 0.05, { press: 'top' }), 0.8);
  const onBranch = (name, along, facing = 1) => {
    const c = make(0, 0.5, 0), { branch } = c;
    const { branch: limb } = index.junctions.find((j) => j.branch.data.name === name);
    // As film.mjs does it: put straight onto the branch.
    c.velocity.set(0, 0, 0);
    branch.enter(limb); branch.phase = 'hold'; branch.along = along; branch.facing = facing; branch.poseAt(along, facing, branch);
    return play(c, 0.3);
  };
  const onVine = () => {
    const { anchor } = vines[0], c = make(anchor.x, 3, anchor.z - 2.2);
    play(c, 2, { yaw: 0, push: 1, until: () => c.position.z > anchor.z - 1.3 });
    play(c, 1.5, { yaw: 0, push: 1, press: 'main', until: () => c.swinger.active });
    return play(c, 0.5);
  };
  const gliding = () => {
    const c = make(20, 30, 10);
    c.position.set(20, 30, 10); c.velocity.set(0, 0, 4);
    return play(c, 1.5, { yaw: 0, push: 1 });
  };
  const bend = RIVER.filter((n) => n.name === 'deep bend')[1];
  const afloat = () => play(make(bend.x, LOWER + 0.1, bend.z), 1.5);

  { const c = ground();
    offers('on the ground', c, 'Jump / - / -');
    offers('beside the swing', c, 'Jump / - / Push', true);
    play(c, 0.4, { press: 'main', until: () => !c.grounded });
    does('Jump jumps', !c.grounded, c);
    play(c, 0.1);
    offers('in a small jump', c, 'Jump / - / -'); }
  { const c = byTrunk();
    offers('beside a tree', c, 'Jump / - / Climb');
    play(c, 0.05, { press: 'top' }); play(c, 0.8);
    does('Climb climbs', c.climber.active, c);
    offers('on a trunk', c, 'Leap / Drop / -');
    play(c, 0.05, { press: 'low' });
    does('Drop lets go of the trunk', !c.climber.active, c);
    const leaper = onTrunk();
    play(leaper, 0.6, { press: 'main', until: () => !leaper.climber.active });
    does('Leap leaves the trunk', leaper.state === 'rise', leaper); }
  { const c = onBranch('Oak branch 1', 1);
    offers('on a branch', c, 'Jump / Drop / Crouch');
    play(c, 0.3, { press: 'top' });
    offers('crouching on a branch', c, 'Jump / Under / Crouch*');
    const hanger = onBranch('Oak branch 1', 1);
    play(hanger, 0.3, { press: 'top' });
    play(hanger, 1.5, { press: 'low', until: () => hanger.under.phase === 'hold' });
    offers('hanging under a branch', hanger, 'Up / Drop / -');
    play(c, 0.3, { press: 'top' });
    does('Crouch switches off again', c.branch.active && !c.branch.crouched, c);
    play(c, 1.5, { press: 'low', until: () => !c.branch.active });
    does('Drop leaves the branch', !c.onTree, c);
    const jumper = onBranch('Oak branch 1', 1);
    play(jumper, 1, { press: 'main', until: () => !jumper.branch.active });
    does('Jump jumps off the branch', !jumper.onTree && jumper.velocity.y > 1, jumper);
    const home = onBranch('Oak branch 1', 0.8, -1);
    for (let i = 0; i < 300 && !home.branch.atTrunk && home.branch.active; i++) play(home, DT, { push: 0.4 });
    offers('back at the trunk', home, 'Jump / - / Climb');
    play(home, 1.5, { press: 'top' });
    does('Climb goes back onto the trunk', home.climber.active, home); }
  { const c = gliding();
    offers('gliding', c, 'Fold / Dive / -');
    const before = -c.velocity.y;
    play(c, 0.8, { yaw: 0, press: 'low' });
    does('Dive dives', c.state === 'dive' && -c.velocity.y > before + 1, c);
    const folder = gliding();
    play(folder, 0.05, { press: 'main' });
    does('Fold folds', !folder.glider.active, folder);
    play(folder, 0.3);
    offers('falling from high up', folder, 'Glide / - / -');
    play(folder, 0.05, { press: 'main' });
    does('Glide opens again', folder.glider.active, folder); }
  { // Folding and opening at any moment of a flight, all the way down.
    let seed = 7, lost = 0, down = 0, folds = 0, step = 0, turn = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let flight = 0; flight < 40; flight++) {
      const x = -20 + random() * 40, z = -10 + random() * 40, y = 12 + random() * 14, c = make(x, y, z);
      c.position.set(x, y, z); c.velocity.set(0, 0, 4); c.root.copy(c.position);
      const place = c.root.clone(), was = c.attitude.clone(), yaw = random() * 6;
      let done = false;
      for (let t = 0; t < 40 && !done; t++) {
        if (c.glider.active) folds++;
        play(c, 0.2 + random(), { yaw, push: 1, press: random() < 0.6 ? 'main' : null, until: () => {
          const flying = !c.onTree && !c.swinger.active;
          if (flying) { step = Math.max(step, c.root.distanceTo(place)); turn = Math.max(turn, c.attitude.angleTo(was)); }
          place.copy(c.root); was.copy(c.attitude);
          return (done = c.grounded || !flying || c.swimmer.active);
        } });
      }
      if (done) down++;
      if (c.position.y < groundHeight(c.position.x, c.position.z) - 0.1) lost++;
    }
    check('folding at any time is safe', down === 40 && lost === 0 && folds > 40 && step < 0.42 && turn < 0.35, `${down} of 40 flights end well, ${folds} moments in a glide, largest step ${step.toFixed(3)} m, turn ${(turn * 57.3).toFixed(1)} degrees`);
  }
  { const c = onVine();
    offers('on a vine', c, 'Let go / Down / Up');
    const from = c.swinger.centre.distanceTo(vines[0].anchor);
    play(c, 1, { press: 'top' });
    const up = c.swinger.centre.distanceTo(vines[0].anchor);
    does('Up climbs the vine', c.swinger.active && up < from - 0.15, c);
    play(c, 0.7, { press: 'low' });
    does('Down slides down it', c.swinger.active && c.swinger.centre.distanceTo(vines[0].anchor) > up + 0.15, c);
    play(c, 0.05, { press: 'main' });
    does('Let go lets go', !c.swinger.active, c); }
  { const c = afloat();
    offers('at the surface', c, 'Leap / Dive / -');
    play(c, 1.2, { press: 'low' });
    does('Dive goes under', c.state === 'swim' && c.swimmer.depth > 0.8, c);
    offers('under water', c, 'Up / Down / -');
    const deep = c.swimmer.depth;
    play(c, 0.4, { press: 'low' });
    does('Down goes deeper', c.swimmer.depth > deep + 0.1, c);
    play(c, 4, { press: 'main', until: () => c.swimmer.under < 0.1 }); play(c, 1);
    does('Up comes back to the surface', c.state === 'float', c);
    play(c, 0.05, { press: 'main' });
    does('Leap leaps out', c.state === 'rise', c); }
  { // Whatever is on offer has a picture, and there are never two buttons for one thing.
    const all = [ground(), byTrunk(), onTrunk(), onBranch('Oak branch 1', 1), gliding(), onVine(), afloat()].map((c) => Object.values(chooseControls(c, false)).filter(Boolean));
    check('each button has a picture and its own job', all.every((set) => set.every((b) => icons[b.icon]) && new Set(set.map((b) => b.command)).size === set.length), `${all.length} situations`);
  }
  { // The tail really drives it: the surge comes twice a beat, as the tail crosses the middle.
    const surge = (deep) => {
      const c = play(afloat(), deep ? 0.9 : 0.01, { press: deep ? 'low' : null });
      play(c, 1.2, { yaw: -Math.PI / 2, push: 1 });
      const { lag } = config, sums = [0, 0, 0]; let last = c.horizontalSpeed;
      play(c, 1.6, { yaw: -Math.PI / 2, push: 1, until: () => {
        const gain = c.horizontalSpeed - last, sweep = Math.sin(c.swimmer.stroke * Math.PI * 2 - lag) ** 2 - 0.5;
        last = c.horizontalSpeed; sums[0] += gain * sweep; sums[1] += gain * gain; sums[2] += sweep * sweep;
        return false;
      } });
      return sums[0] / Math.sqrt(sums[1] * sums[2]);
    };
    const { swimmingConfig: { stroke: config } } = await load('/src/data/swimming.ts');
    const [top, under] = [surge(false), surge(true)];
    check('speed surges with the tail beat', top > 0.4 && under > 0.4, `match ${top.toFixed(2)} at the surface, ${under.toFixed(2)} under water`);
  }
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} failed` : '\nAll control checks passed');
process.exit(failures ? 1 : 0);
