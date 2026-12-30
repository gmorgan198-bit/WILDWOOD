# Devlog

## Status
Creature rig and Stage 2 (movement): built and deployed, feel approved on the phone.
Stage 3A (trunks) and 3B (on branches) are approved. 3C (under branches) became Stage 7B.
Stage 4 (gliding and vine swinging) is live and works on the phone. Easier vine catching and a longer glide, from phone
feedback, are live and waiting for a second look.
Stage 5 (water and swimming) is live (27 Dec 10:15).
Controls overhaul and tail-driven swimming are live (27 Dec 12:31), waiting for phone feedback.
Stage 6 (forest) is in three parts. 6A, the look and the forest floor, is live (27 Dec 13:18) and runs smoothly on
the phone on High. 6B, the canopy and linked routes, is live (27 Dec 14:28) and also runs
smoothly there on High. 6C has begun: climbing every tree, and the fix for the flip in a trunk leap, are live
(27 Dec 18:00). Wildlife is live (27 Dec 18:19) and runs smoothly on the phone, no issues reported. Falling leaves,
pollen, dust and fireflies (18:39) and richer colours from a reference photo (18:51) are live. The Ultra setting
is live (27 Dec 19:03), and its look and smoothness are approved on the phone. Day and night, the last
of 6C, is live (27 Dec 20:33) and its look is approved. Stage 6 is done.
Stage 7A, climbing rock, is live (27 Dec 21:22).
Calmer side climbing, asked for after phone testing, is live (28 Dec 19:28).
Stage 7B, under branches, is live. Stage 7 is done.
Stage 8, the creature's look, is live (28 Dec 23:40). On the phone Ultra got hot after a few minutes: 53 frames a second,
19 ms, 2.4 million triangles. The cooler Ultra (29 Dec 03:24) is confirmed much cooler on the phone, without figures.
Stage 9A, the wood goes on, is live (29 Dec 13:22) and runs smoothly on the phone, without figures.
Ultra still got a little hot after a few minutes with 9A, with no dropped frames. A lighter setting cooled it.
Stage 9B, places worth finding, 9C, finding the way, and a cooler Ultra are live (29 Dec 17:21). A top speed of 16 m/s, asked for
with them, followed the same day. The top speed works on the phone and feels very good, but he sometimes outran the land being
made in front of him. The fix (30 Dec 04:42) is confirmed on the phone: nothing pops up and it runs smoothly. Ultra still gets a little
warm, without figures. High is there for when that matters. 9B and 9C are approved on the phone. Stage 9 is done.
Stage 10A, lakes, is merged (30 Dec) and waits for a phone test.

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
- Top speed, 16 m/s (29 Dec): kept straight for about 5 s, the gallop builds on past 8.6. A new clip, `bolt`, takes longer
  strides rather than quicker ones; every approved clip is unchanged. He turns wider (about 8 m), and stops in about
  15 m. A vine caught above 11 m/s slides through the paws, so he is not flung over its branch.
- Climbing 3A: grab a trunk by jumping at it or with the Climb button, climb up, down,
  diagonally and around, scramble, rest, leap off, drop, step off at the bottom.
  Seven clips, paws locked to the bark, and a grove of three linked trees near the start.
- Climbing 3B: steer from a trunk onto a branch with a pull-up, walk, run, balance, crouch,
  crawl, turn round, go back to the trunk, jump to other branches with slight aim help,
  land, drop off. Head-first descent on trunks. Seven more clips. The tail bends round bark.
- Stage 4: membranes open by themselves on a high jump, or with Jump in the air. Steer, pitch,
  dive, pull up, brake to land. Vines to catch, swing, pump, climb, slide down and let go of.
  Four new clips, and a course of five trees and four vines beyond the start (`src/world/glade.ts`).
- Stage 5: a test river behind the start with a waterfall pool, run, ford, rapids, deep bend, shallows
  and still pond, each with its own depth and current. Paddle, sprint, float, turn, dive, swim under
  water, come up, leap out, wade, walk out. Four new clips. Moving surface, reflections, foam, ripples,
  splashes, bubbles, mist, caustics, drifting leaves, wet fur that drips and dries.
- Controls overhaul: three button places instead of four buttons, shown only when useful, with pictures
  and labels. Running is a push past the stick's outer ring. One menu button for settings and fullscreen.
- Swimming by tail: under water a wave up and down the body, at the surface slow sweeps from side to side.
- Stage 6A: 90 great trees with buttressed, mossy feet and roots, 99 slender conifers, ferns, shrubs, sorrel,
  worn rocks, fallen trunks, trails, mossy banks and cliff, low sun with haze, sunbeams and leaf shade, wind,
  and plants that lean away from the creature. A Detail setting: Low, Medium, High.
- Stage 6B: six great climbing trees with 18 high branches and three vines, linked to each other, the grove, the
  glade and the waterfall pool. A leaning trunk to run up and rocks to hop replace the test ramps and blocks.
  Fuller canopy.
- Stage 6C, first part: every trunk inside the world can be climbed (98 slender, 46 great), buttresses included.
  Leaves between the camera and the creature thin out.
- Stage 6C, wildlife: songbirds, red squirrels, butterflies, dragonflies over the river, and large birds circling above
  the trees. Birds fly off and squirrels run up the far side of their tree when the creature comes near, sooner if it runs.
- Fixed from 3B: landing on a branch while facing the trunk could slide the creature metres along it.

- Stage 6C, air: falling leaves that swing down, lie a while and go, pollen and dust that show only in sunlight, and
  faint fireflies in the shade.

- Ultra, a fourth Detail setting: soft shade where things meet, golden light in the air, a gentle glow, sharper and wider
  shadows that plants cast too, about twice the ferns, grass, and shaggy moss on the great trunks.
- Day and night: a 24-minute day through dawn, morning, midday, dusk and a moonlit night, with a Time of day setting that
  can hold any of them. Animals sleep at night and fireflies come out from dusk. The game starts in the approved morning.
- Richer colours by request: bluer sky and haze, golden sun, beams and moss edges, greener plants, redder bark and earth.
- Stage 7A: a 13 m crag west of the grove with a trail to it. Climb its faces, slight overhangs and corners, stand up on
  ledges and the top, go over an edge head first with Climb, leap or drop off. The waterfall cliff can be climbed too, out
  of the pool and back down into it, and so can boulders 2 m tall or more. Four slender trees and two stones went.
- Side climbing was 2.7 strides a second against 1.4 going up. Its steps now reach 19 cm, not 11, and it goes at 0.34 m/s,
  or 0.5 with Sprint, not 0.42 and 0.7: 1.3 and 1.8 strides a second. On trees and rock. The sideways parts of
  `approved-moves.json` were recorded again; ground and straight-up scenes came out the same.
- A fast glide into the side of a branch could carry the body into the bark. Such landings now swing wider.
- Stage 7B: hang under all 35 climbable branches. Climb up beneath one and keep pushing, or Crouch then Under from on top.
  Go along, turn round, go round the side and over, Up to pull up, Drop to let go and land feet down.
- The snap at one treetop is fixed: a branch in the way may only push a climber 0.12 radians round the trunk in a step.
- Stage 8: layered fur, long on the neck, cheeks, chest and tail and short on the face and paws. It stirs, lies flat when
  wet and dries. Streaked eyes whose pupils open at night, a leathery nose with nostrils, 28 curved whiskers and brow hairs.
- Stage 9A: the world is 1 km across, with the first wood in its middle. Beyond it are hills, animal paths, clearings, about
  13,600 trees that can all be climbed, boulders, fallen trunks, plants, and the animals. It loads round the creature.
- Stage 10A: six lakes, 9 to 17 m deep and about 60 m across, one in most directions from about 125 m out. Boulders, reeds, lily pads,
  waterweed, one island. They mirror the trees on their own shore. Under water: clearer, sunbeams, darker with depth.

## Decisions
- Land beyond the first wood is worked out from each place alone (`src/world/wild.ts`, numbers in `src/data/world.ts`), so it
  is the same in any order. Nothing is stored. The first wood's own layout, plants and ground did not change.
- `src/world/stream.ts` makes the world in 40 m squares, for at most about 2 ms a frame, and puts them away behind the creature.
  Solid things are made within 46 m, and at once if they are ever missing within 9 m, so there is always ground.
- Lakes are data in `src/data/lakes.ts`, shaped in `src/world/lake.ts` and drawn by `src/render/water/lakes.ts`, square by square like
  the land. Swimming did not change. `River.read` answers for both. `check-lakes.mjs` swims, dives and climbs out of each.
- A lake's sites are clear of the first wood and the rings of great trees, which still choose their places by the land before lakes.
- The underside of all water is now hazed as everything else is. On High there used to be a bright band above the shore.
- The rescue for falling out of the world counted anything below 20 m. It now also looks at how deep the ground is.
- Land is planned from 1.2 s ahead of him, ground before plants, with up to 4 ms a frame at top speed instead of 2 (`rush` in
  `src/data/world.ts`). At 16 m/s the first missing ground was 12 m ahead at worst, and is now over 75. `check-ahead.mjs` checks it.
- What is new joins the draws of the first wood (`Scatter.add`), so draw calls hardly change. The maps of trunk shadows, floor
  and height follow the creature in steps of 20 m, which are whole dots of each map, so nothing shifts when they move.
- Stage 9B: three more kinds of wood from about 100 m out (`woodsAt` in `src/world/wild.ts`): golden larches, stony ground with
  boulders to climb, and misty ferny hollows with the widest trees. 81 stands of four to six great branching trees (`stand`),
  with vines, in a ring so that each can be jumped round. The nearest is 122 m from the start.
- Stage 9C: it begins where the creature last stood (`src/core/place.ts`, `src/world/room.ts`). A creature that rests far from
  the start sees amber lights drift towards home, which stay with it as it follows (`wayHome.ts`, numbers in `src/data/home.ts`).
  The menu can turn them off, and has a way straight back to the start. Checked by `check-home.mjs`.
- Ultra, cooler again: 21% fewer pixels (now as many as High), fewer looks for shade and light in the air, a slightly smaller
  shadow picture, and plants that can't cast a shadow in view are left out of it. On a computer it looks the same.
- `check-stands.mjs` climbs, jumps round and swings in four of them, and checks that each kind of wood is there.
- `check-world.mjs` sprints 1.6 km through it, climbs trees far out, and checks that nothing is left behind.
- The creature's look is `src/render/creature/`, numbers in `src/data/creatureLook.ts`. It is laid over the same model file at
  the start: it reads the bones and never writes to them. All 49 filmed moves have the same bones as the build before it.
- Fur is one draw of the skin's mesh in up to 32 layers on Ultra, 20 on High, 12 on Medium and none on Low (`fur` in
  `qualityLevels`), fewer when the camera is further off. Outer layers go first, so hidden ones cost less.
- After the phone got hot, Ultra has 2.25 pixels instead of 2.5, plants and full detail a little less far out, a 3072 shadow
  picture, and fewer fur layers at a normal camera distance. A frame costs about a third less on a computer without a
  graphics chip, which is only a rough guide to the phone. There, plants were half of the cost, shadows a third, fur a tenth.
- Frames are limited to about 60 a second unless the menu says otherwise. Only whole ticks of the screen are left out.
- Ferns between the eye and the creature thin out, as leaves did, and it gets more light at night, so it can always be found.
- Rosetted parts have shorter fur than a wild coat might, because long fur blurs the markings.
- The model's modelled points on cheeks, chest and crest, which stood in for fur, are smoothed off at the start (`trim.ts`).
- Hanging has its own climber, `src/character/underClimber.ts`, with its numbers in `src/data/under.ts`. Its place is a
  distance along the branch and an angle round it. The held stick goes on meaning onwards after coming out from a trunk,
  until it is let go, while the camera comes round. The camera also drops to see under the branch.
- `approved-moves.json` still plays trunk climbing without reaching under, to prove it is the same. `check-under.mjs` has the rest.
- Rock has its own climber, `src/character/rockClimber.ts`, beside the tree one. The body follows a smoothed distance to the
  solid rock, felt for in seven places, and the paws reach for the rock itself. Numbers are in `src/data/rocks.ts`.
- The crag is one function in `src/world/crag.ts`. What is solid is every other point of what is drawn.
- The Dive button held goes past rock without catching it. A jump that would clear a ledge lands on it instead of catching.
- `check-rock.mjs` climbs the crag from 48 sides, over its edges, round it, and at random for 16 minutes of play.
- By request there is no longer a limit on draw calls or triangles. Looks come first, on Ultra; the other settings stay light.
- Ultra finishes the whole picture after drawing it (`src/render/finish.ts`, numbers in `src/data/finish.ts`). This reverses
  the earlier choice of no post-processing, by request, and only for Ultra. The others draw straight to the screen as before.
- Light in the air is worked out along each line of sight from the same trunk shadows and leaf gaps that light the ground.
  The older sunbeams stay on top of it, as they give the crisp edges. Both are off under water, which has its own light.
- Colour is set at its source (sun, haze, sky, moss, bark and leaf pictures), with a light final grade in
  `forestConfig.grade` that lifts dull colours more than bright ones, so nothing turns garish.
- What drifts in the air is `src/render/forest/drift.ts`, numbers in `src/data/drift.ts`. Each one's place follows from
  the time alone, worked out on the graphics chip, so it is two draws and no work for the processor. Leaves fall
  through branches and rocks, and land only on ground and water.
- Wildlife is `src/wildlife/` (what they do), `src/render/wildlife/` (shapes made in code, one draw per kind, bent in
  the shader) and `src/data/wildlife.ts` (numbers). It is only for show: nothing in the game depends on it. A small
  number live round the creature, and those left behind move in ahead of it, so the whole wood seems full.
- `check-wildlife.mjs` follows four minutes of play. A number after it starts elsewhere on the route: try several.
- The ground is drawn in 25 tiles, so what is out of view costs nothing. Its shape is unchanged.
- The forest is data in `src/data/forest.ts`; `src/world/forest.ts` places it; `src/render/forest/` draws it.
  All textures are drawn in code at start-up. There is no real bloom: haze glows towards the sun instead.
- One clock, `src/render/daylight.ts`, drives all light through shared shader values. Its numbers, five looks and a timetable,
  are in `src/data/daylight.ts`. Nothing else keeps time, and movement does not know about it.
- Trunk shadows for the whole wood are one map (`shadeMap.ts`), drawn by the graphics chip again each frame as the sun moves:
  one small extra draw. Only things near the creature cast live shadows.
- The sun and moon change places at two moments when neither gives light. The sky gives more then, so it is never too dark.
- River reflections are pictured once for each of the five looks at the start and mixed, so play never pauses to redo them.
- `check-daylight.mjs` follows a whole day: no jumps in the light, an exact morning, and animals that keep the hours.
- Forest trunks are `Stem` limbs (`src/world/stem.ts`), built from the same layout that is drawn and made solid. The
  climber follows bark that is not round by measuring its slope. Round limbs use the same maths as before.
- A leap off any trunk can no longer flip over in one frame, by request. The approved recording was made again for
  this: only the turn of the body in the air differs, never a place, speed or state.
- `check-trees.mjs` climbs every tree up and down. `0 2` and `1 2` run it as two halves at once.
- The high routes are data in `src/world/canopy.ts`, with a list of every way across. `check-canopy.mjs` climbs to
  every branch and makes every crossing with ordinary inputs. Climbing code did not need changing for them.
- Plants and trees are drawn by squares of ground in view, with simpler shapes far off (`scatter.ts`).
- `scripts/check-forest.mjs` checks trails, tree and log collision. It runs in `check:movement`.
- Gliding is lift, drag and gravity acting on speed. The player only sets body angles, so height
  is always paid for. Guidance towards a branch or vine bends the path but never adds speed.
- A small jump or a plain drop never opens the membranes, nor does a jump with a branch just ahead.
  A fast leap off a trunk high up now does, which is a change from 3A.
- The vine is a weight on a rope solved directly, not a physics joint: exact length, no stretch.
  The visible vine follows it. A hard catch slips through the paws briefly instead of stopping dead.
- Letting go keeps the exact speed. There is no Grab button (phone feedback): it goes for a
  vine it is flying at and reaches out for it. Steering away or holding Dive passes it by.
- After phone feedback the glide sinks about a third slower: 3.9 m forward for each 1 m down.
- Each button place keeps its meaning: main jumps or leaves, low goes down, top climbs, goes up or
  crouches. `src/input/controls.ts` decides what is shown, and `check-controls.mjs` presses all of it.
- Fold is its own command. Jump in a glide used to fold and open again one step later, so it did nothing.
- The swimming wave outruns the water, its tip sweeps about a third of the distance covered in a beat,
  and the push comes as the tail crosses the middle. At the surface the tail rolls on edge so its fork
  meets the water. Average speeds are the same as before.
- The creature model is in `src/assets/`, so its built name changes with its contents. It used to keep one name, and just after
  the top speed went live a phone paired the new code with its old model and could not start (no clip "bolt").
- Each build has a version, shown in the overlay. The page compares it with the site's
  `version.json` and offers a reload when it is old, because phones bring back old pages.
- The river is data in `src/data/river.ts`. Ground, collision, water, foam and physics all follow it.
  The ground is four times finer along it and unchanged everywhere else.
- Swimming is weight, lift from three body balls, and drag against the moving water, so currents need
  no special case. Dive stays down until Up is pressed. Over deep water a jump of up to 5 m plunges
  in and does not open the membranes, unless Jump is pressed in the air.
- Each underwater thing colours itself by its own depth, so no second pass over the scene is needed.
  Reflections are two pictures taken once at the start.
- `scripts/check-water.mjs` covers the river with inputs alone. Film jobs: `scripts/film-water-jobs.json`.
- `check-movement.mjs` replays the old approved play on the land as it was before the river.
- `scripts/check-air.mjs` checks flight energy, pendulum period and every challenge by inputs alone.
  It runs as part of `check:movement`. Film jobs are in `scripts/film-air-jobs.json`.
- On a branch the creature is always on top, facing out or in, and never tips off by walking.
  It leaves by jumping, dropping or climbing back onto the trunk.
- Holding down on a trunk for about 0.4 s turns it head-first. A shorter pull still backs down.
  This is the only deliberate change to 3A.
- Pull-ups, turns and landings are planned moves: the whole path is known at the start, so
  it can be checked for obstacles and the paws can step ahead to where they will be needed.
- Aim help only picks a branch already faced, within 0.3 rad, and only if the flight is clear.
- `check:movement` replays recorded 3A play and fails if any of 1785 moments differ.
  Old clips and mesh are byte-identical (`scripts/compare-clips.mjs`). Branch film jobs
  are in `scripts/film-branch-jobs.json`.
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
- No service worker until late. Pixel ratio capped by the Detail setting: 1, 1.5, 2 or 2.5.
- The repository is public: only commit assets whose licence allows
  redistribution, and log them in `ASSETS.md`.

## Known issues
- 9B is not tested on the phone. Its vines and the leaves on its branches appear at 46 and 70 m. Loading while running flat out added about 2 ms of processor time a frame on a computer. Near
  the edge of the first wood Ultra draws up to 15% more triangles than before, as there was nothing beyond it.
- 10A is not tested on the phone. There are no fish, and there is still no breath limit. The edge of the world is an unseen wall at 500 m.
- The low sun now throws shadows of the new trees into the edge of the first wood.
- The mouth does not open and there are no expressions but blinking. Those need a resculpted model.
- 6A was reported smooth on the phone on High, without figures. Heat after 10 minutes is not recorded.
- 6B was reported smooth on the phone on High, without figures. With wildlife, High here is up to 91 draw calls and about
  485k triangles. Ultra is up to about 115 and 1.06 million, and was reported smooth on the phone with no drops, without
  figures. Heat after 10 minutes on Ultra is not recorded.
- The boughs of forest trees can't be climbed. Small roots are not solid.
- By the crag, Ultra draws up to about 2.8 million triangles, against 1.06 million elsewhere. Not tested on the phone.
  `crag` in `qualityLevels` sets how near it is drawn in full. It also adds a moment to the start.
- Two old stones at the lip of the waterfall jut out past the cliff, which shows now that it can be climbed.
- Starting takes a little longer, as ten reflection pictures are taken instead of two. Not measured on the phone.
- Reflections do not show the creature or other moving things.
- There is no breath limit yet, and the creature does not shake itself dry.
- First download is about 3 MB, mostly Rapier's embedded engine.
- The tail can still brush up to 5 cm into bark when climbing down onto a branch.
- A vine can cross close to the camera for a moment as the creature passes it.
- In a big swing while climbing the vine, the paws can sit up to 6 cm off their grip.

## Next
Roadmap, agreed 27 Dec. Each stage is split into small parts, each approved on its own. Every mechanic so far must keep
working, and the recorded-movement check runs throughout.
1. Stage 7, climbing: live.
2. Stage 8, the creature's look: live.
3. Stage 9, a large world. 9A, the land, 9B, kinds of wood and branching trees with vines, and 9C,
   remembering the place and the way home, are live.
4. Stage 10, big water. Asked for 29 Dec: large, deep water, and underwater caves to explore. 10A, lakes: merged. 10B: wide, deep
   rivers. 10C: tall waterfalls. 10D: underwater caves, and whether there is a breath limit.
5. Stage 11, hunting: stalk, chase and pounce on prey. Suggested: no gore. Open: hunger or another reward.
6. Stage 12, being hunted: predators on the ground, in the trees and in the water, that follow sight, sound and scent.
   Suggested: a caught creature is hurt and can struggle free, losing little if it fails.

Still open from before: heat on Ultra after 10 minutes with the day moving, a second look at the Stage 4 changes, and
the phone test of 10A.
