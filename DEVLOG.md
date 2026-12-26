# Devlog

## Status
Creature rig and Stage 2 (movement): built and deployed, waiting for a phone test.

## Done
- M1 foundation: Vite, strict TypeScript, three.js, GitHub Pages deploy.
- Creature: big-cat restyle, 40-bone rig, eight clips, live membranes, blinking,
  gaze, tail, ear and spine motion, paws fitted to the ground.
- Movement: walk, jog, sprint, variable jump, air control, slopes, landing.
- Follow camera with collision, floating stick, jump, sprint, context action,
  saved sensitivity settings, movement lines in the debug overlay.
- Test course: ramps at 15, 28, 40 and 60 degrees, steps, logs, a swing to push.
- `npm run check:movement` tests the movement code, and runs before each deploy.

## Decisions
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
- Tree crowns have no collision, so the camera can pass through leaves.

## Next
1. Phone test and tuning of feel.
2. Climbing and leaping between trunks, then gliding.
