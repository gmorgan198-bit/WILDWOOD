# Devlog

## Status
Creature rig and Stage 2 (movement): built and deployed, feel approved on the phone.
Stage 3 (climbing) is split in three. Part 3A, trunks, is built, deployed and approved. Next is 3B.

## Done
- M1 foundation: Vite, strict TypeScript, three.js, GitHub Pages deploy.
- Creature: big-cat restyle, 40-bone rig, ten clips, live membranes, blinking,
  gaze, tail, ear and spine motion, paws fitted to the ground.
- Movement: walk, jog, sprint, variable jump, air control, slopes, landing.
- Follow camera with collision, floating stick, jump, sprint, context action,
  saved sensitivity settings, movement lines in the debug overlay.
- Test course: ramps at 15, 28, 40 and 60 degrees, steps, logs, a swing to push.
- `npm run check:movement` tests the movement code, and runs before each deploy.

- Weight pass after phone feedback: slower cadence with longer strides, gentler
  acceleration, and a new pounce (load, drive, stretch, tuck, forepaws land first).
- Full-speed gallop: a held sprint builds from 5.2 to 8.6 m/s on straight runs, with
  longer strides and a wider view. Sharp turns spend it. Jumps keep it.
- Climbing 3A: grab a trunk by jumping at it or with the Climb button, climb up, down,
  diagonally and around, scramble, rest, leap off, drop, step off at the bottom.
  Seven clips, paws locked to the bark, and a grove of three linked trees near the start.

## Decisions
- A climber's place is a distance along a limb and a direction out from it, so it can't
  slip through or drift off. Trunks and branches share this, ready for 3B and 3C.
- Trees are data in `src/world/grove.ts`. Bark mesh, collision and climbing are all built
  from it, so a new tree needs no new code. A grid finds nearby limbs.
- Running into a trunk never grabs it. Only a jump or the button does.
- Tools: `scripts/film.mjs` renders film strips of the real game and measures jerks and paw
  slip. `art/creature/clips.py` re-bakes the clips in seconds without Blender.
- Rebuilding the model left the ten original clips and the mesh byte-identical.
- The leap is one clip timed to the predicted touchdown, so the forepaws reach for
  the real ground on any height of jump.
- The creature came before movement, so movement is tuned to its real size.
- Body collision is three spheres along the back, plus a sphere cast for ground.
- Clips are authored as code in `art/creature/motion.py`, with planted paws moving
  at exact ground speed. Playback follows real speed, so paws don't slide.
- Membranes are computed from the skeleton, not skinned (see the design doc).
- Sprint is a toggle that ends when the stick is released.
- Blender is a build tool only. It is not needed to run the game.
- No service worker until late. Pixel ratio capped at 1.5. No post-processing.
- The repository is public: only commit assets whose licence allows
  redistribution, and log them in `ASSETS.md`.

## Known issues
- No phone measurements yet: fps, worst frame time, heat, control feel.
- First download is about 3 MB, mostly Rapier's embedded engine.
- Frame rate is uncapped. Decide on a cap after the phone test.
- The tail can pass through a branch while climbing past one.
- Only the three grove trees can be climbed. Collision on the others does not match
  their tapered trunks.
- Branches are solid, but proper movement along them is 3B.
- Tree crowns have no collision, so the camera can pass through leaves.

## Next
1. Phone numbers still needed: fps, worst frame time and heat after 10 minutes.
2. 3B, on branches: trunk to branch, walk, run, balance, crouch, crawl, turn, head-first
   descent, jumps between branches with slight aim help.
3. 3C, under branches: hang, move upside down, pull up, drop to a lower branch.
4. Gliding. Later: a faster gallop, perhaps 15 to 25 m/s, which needs a bigger world.
