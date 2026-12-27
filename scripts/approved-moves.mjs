/**
 * Plays fixed inputs through the movement code and notes where the creature is.
 * `approved-moves.json` holds the notes from the approved Stage 2 and 3A build, so
 * check-movement.mjs can prove that ground movement and trunk climbing are unchanged.
 * Re-record only after a change to those has been approved:
 *
 *     node scripts/check-movement.mjs --record-approved
 */
export const NOTE_EVERY = 12;
/** Climbing stays below the lowest branch, where 3B adds nothing. */
const CEILING = 1.6;

export function playApproved({ spawn, settled, mounted, still, trunks, DT }) {
  const scenes = {};
  const play = (name, c, steps, intent, again) => {
    const notes = [];
    for (let i = 0; i < steps; i++) {
      if (again && i % 90 === 0 && c.grounded) c = again(i);
      c.step(intent(i, c), DT);
      if (i % NOTE_EVERY) continue;
      const numbers = [c.position.x, c.position.y, c.position.z, c.yaw, c.attitude.x, c.attitude.y, c.attitude.z, c.attitude.w];
      notes.push([c.state, ...numbers.map((n) => Math.round(n * 1e4) / 1e4)]);
    }
    scenes[name] = notes;
  };
  const dice = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seen = (c, x, y, more) => {
    const viewYaw = c.yaw, sin = Math.sin(viewYaw), cos = Math.cos(viewYaw);
    return { ...still, stickX: x, stickY: y, viewYaw, x: sin * y - cos * x, z: cos * y + sin * x, ...more };
  };

  for (const seed of [3, 17, 29]) {
    const random = dice(seed);
    let now = still;
    play(`ground ${seed}`, settled(), 60 * 60, (i) => {
      if (i % 24 === 0) {
        const a = random() * Math.PI * 2, push = random() < 0.12 ? 0 : 0.3 + random() * 0.7;
        now = { ...still, x: Math.sin(a) * push, z: Math.cos(a) * push, sprint: random() < 0.6, jumpHeld: random() < 0.5 };
      }
      return { ...now, jumpPressed: i % 24 === 0 && now.jumpHeld };
    });
  }
  trunks.forEach((trunk, t) => {
    const random = dice(41 + t);
    let now = [0, 0, {}];
    play(`trunk ${trunk.data.name}`, mounted(trunk, 1 + t), 45 * 60, (i, c) => {
      if (i % 30 === 0) now = [random() * 2 - 1, random() * 1.45 - 0.45, { sprint: random() < 0.4, jumpHeld: random() < 0.5 }];
      const high = c.climber.active && c.position.y > trunk.samples[0].centre.y + 0.5 + CEILING;
      const press = i % 30 === 0 ? { jumpPressed: random() < 0.08, actionPressed: !c.climber.active || random() < 0.05 } : {};
      return seen(c, now[0], high ? -0.45 : now[1], { ...now[2], ...press });
    }, (i) => mounted(trunk, i));
    // Straight up past the branches, then a gentle pull to back down a little.
    play(`to the top of ${trunk.data.name}`, mounted(trunk, 4 + t), 14 * 60, (i, c) => seen(c, 0, i < 600 ? 1 : i < 660 ? 0 : -0.45, { sprint: i % 200 < 100 }));
  });
  return scenes;
}
