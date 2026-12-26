# Devlog

## Status
Milestone 1 (foundation): built, waiting for a phone test on the OnePlus 15.

## Done
- Vite, strict TypeScript and three.js project; deploys to GitHub Pages from `main`.
- Lit test scene, touch orbit and pinch zoom, debug overlay.
- Fixed 60 Hz simulation step with interpolated rendering.
- Fullscreen button with landscape lock, rotate prompt, web manifest.

## Decisions
- Rapier arrives in M2, when something needs physics.
- No service worker until late: it can leave a phone on an old build.
- Pixel ratio capped at 1.5. No post-processing.
- Frame rate is uncapped for now, to measure what the phone does.
- The overlay counts every pass, shadows included.
- The repository is public: only commit assets whose licence allows
  redistribution, and log them in `ASSETS.md`.

## Known issues
- Not yet tested on a real phone. Emulated-touch checks only.
- Test scene geometry is throwaway.

## Next
1. Phone test, then approval of M1.
2. Protagonist stage has been requested: original gliding mammal, skeletal rig,
   animation clips with blending, secondary motion. Starts once M1 passes.
   Decide first whether it goes ahead of M2 movement.
