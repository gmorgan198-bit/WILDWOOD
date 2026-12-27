/**
 * Checks the day without a browser: that the morning is the approved one, that nothing about the
 * light ever jumps, that the sun and moon change places unseen, and that animals keep the hours.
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
  const { Daylight } = await load('/src/render/daylight.ts');
  const { daylightConfig, looks } = await load('/src/data/daylight.ts');
  const { SUN } = await load('/src/data/forest.ts');
  const day = new Daylight();
  const { uniforms: u, now } = day;

  check('the game starts in the approved morning', u.uSun.value.distanceTo(SUN.clone().normalize()) < 1e-9 && now.numbers.strength === looks.morning.light.strength && now.colours.haze.getHex() === looks.morning.haze.colour && now.numbers.density === looks.morning.haze.density,
    `sun ${u.uSun.value.toArray().map((n) => n.toFixed(3))}, strength ${now.numbers.strength}`);

  for (const name of Object.keys(looks)) {
    day.keep(name);
    day.update(5);
    const { from, to, part } = day.between;
    if ((part < 1e-6 ? from : to) !== name || Math.min(part, 1 - part) > 1e-6 && from !== to || u.uLit.value !== 1) check(`${name} can be kept`, false, JSON.stringify(day.between));
  }
  check('each time of day can be kept', day.minute === daylightConfig.peak.night, 'the clock stays put');

  // All the light there is, as one list of numbers, twenty times a second for a day and a bit.
  const all = () => [
    ...Object.values(now.colours).flatMap((colour) => colour.toArray()), ...Object.values(now.numbers),
    ...['uHazeGlow', 'uDisc', 'uAirLight', 'uGlint', 'uDust', 'uLeafSun'].flatMap((name) => u[name].value.toArray()), u.uBeamStrength.value, u.uMoon.value, u.uLit.value,
  ];
  day.set(daylightConfig.peak.morning);
  day.keep('moving');
  const steps = 24 * 60 * 20;
  let before = all(), worst = 0, lowest = 1, turned = 0, swaps = 0, brightSwap = 0, slowest = 9;
  const sun = u.uSun.value.clone(), was = new Vector3();
  for (let i = 0; i < steps; i++) {
    was.copy(sun);
    day.update(1 / 20);
    sun.copy(u.uSun.value);
    const after = all();
    after.forEach((value, k) => { worst = Math.max(worst, Math.abs(value - before[k]) / Math.max(1, Math.abs(value))); });
    if (after.some((value) => !Number.isFinite(value))) worst = Infinity;
    before = after;
    const turn = was.angleTo(sun);
    if (turn > 0.01) { swaps++; brightSwap = Math.max(brightSwap, u.uLit.value); } else turned = Math.max(turned, turn);
    lowest = Math.min(lowest, sun.y);
    slowest = Math.min(slowest, now.numbers.fill);
  }
  check('a day is 24 minutes', Math.abs(day.minute - daylightConfig.peak.morning) < 0.01, `back to the morning after ${steps / 20 / 60} minutes`);
  check('the light never jumps', worst < 0.005, `most in a twentieth of a second ${(worst * 100).toFixed(2)}%`);
  check('sun and moon change places unseen', swaps === 2 && brightSwap < 0.002, `${swaps} times, at ${(brightSwap * 100).toFixed(2)}% of full light`);
  check('shadows glide', turned < 0.0015 && lowest > 0.13, `most ${(turned * 57.3).toFixed(3)} degrees in a twentieth of a second, never lower than ${(Math.asin(lowest) * 57.3).toFixed(0)} degrees`);
  check('never too dark to play', slowest > 1.8, `least light from the sky ${slowest.toFixed(2)}`);

  // Animals go at night, and come back in the morning.
  const { createLayout, groundHeight } = await load('/src/world/layout.ts');
  const { PhysicsWorld } = await load('/src/physics/physicsWorld.ts');
  const { Limb } = await load('/src/world/limb.ts');
  const { createStems } = await load('/src/world/stem.ts');
  const { Wildlife } = await load('/src/wildlife/wildlife.ts');
  const layout = createLayout(), limbs = layout.limbs.map((data) => new Limb(data)), stems = createStems(layout);
  const wild = new Wildlife(await PhysicsWorld.create(layout, limbs, stems), limbs, stems);
  const animals = [...wild.birds, ...wild.squirrels, ...wild.butterflies, ...wild.dragonflies, ...wild.soarers];
  const creature = new Vector3(0, groundHeight(0, 0), 0);
  let popped = 0;
  const live = (seconds, share) => {
    for (let i = 0; i < seconds * 60; i++) {
      const sizes = animals.map(({ awake, grown }) => (awake ? grown : 0));
      wild.update(creature, 0, 0, 1 / 60, share);
      animals.forEach(({ awake, grown, at }, k) => {
        if (Math.abs((awake ? grown : 0) - sizes[k]) > 0.05 && at.distanceTo(creature) < 14) popped++;
      });
    }
    return animals.filter(({ awake }) => awake).length;
  };
  const [noon, night, again] = [live(20, 1), live(60, 0), live(20, 1)];
  check('animals sleep at night and come back', noon > 30 && night < noon * 0.25 && again > 30 && popped === 0, `${noon} by day, ${night} still close by at night, ${again} next day, ${popped} seen to vanish`);
} finally {
  await vite.close();
}
console.log(failures ? `\n${failures} daylight checks FAILED` : '\nAll daylight checks passed');
process.exit(failures ? 1 : 0);
