# Protagonist design

Status: part 1, awaiting approval. The name "Sorrel" is a working title.

## Identity
A solitary canopy forager, built like a marten and at home in the air. No single
real animal: the parts below should read as one plausible species.

| Feature | Design | Why |
|---|---|---|
| Silhouette | Long low body, deep chest, big upright ears, tail held high | Recognisable from behind, where the player mostly looks |
| Forked rudder tail | Slim furred tail ending in two feathered lobes | Signature. Steers in flight, balances on branches. Not a bushy squirrel tail |
| Autumn-leaf membranes | Bark-brown on top, glowing russet with leaf veins below | Hidden at rest, revealed when gliding |
| Lichen crest | Pale ridge from brow to shoulders | Can lift or flatten with mood |
| Dappled coat | Light flecks, like sun through leaves | Camouflage. No stripes, so not a sugar glider |
| Face | Tapered muzzle, large amber eyes, dark brow, pale swept cheeks | Expressive without being cartoonish |
| Paws | Four digits and an opposable thumb, hooked claws | Reads as a climber, grips vines and branches |

## Size (metres)
Head and body 0.55, back height 0.33, tail about 0.65, glide span about 0.65.
World scale is 1 unit to 1 metre.

## Palette
Bark `5d5044`, umber `382e28`, lichen `a3a48f`, cream `cdbfa3`,
russet `c4683a`, vein `7a3520`, amber `b8772a`.

## Membranes
- Main sheet: flank to a cartilage spur behind the wrist, back to the ankle.
- Front web: neck to wrist, for steering.
- Folded, the main sheet lies in soft pleats along the flank.
- Folded and spread sheets share one vertex layout, so one mesh can do both.

## Rig plan (part 2)
About 65 bones: root, pelvis, spine ×3, neck ×2, head, jaw, ears ×2 each,
eyelids, four limbs with digits, tail ×8, rudder ×2, membranes ×6 each side.

- Membrane bones run in ribs from flank to edge. Clips set fold and spread;
  code adds airflow and turning on top.
- Tail, ears and crest: clip pose first, then spring motion.
- Head look and tail counter-balance are procedural layers after the mixer.
- Gameplay outputs state only (speed, grounded, turn rate). The animation layer
  reads it and never drives movement.

## Budget
Final model: 35k triangles close up, with 15k and 5k LODs, 4 materials or fewer,
2K textures as KTX2. Fur: textured fur cards at ruff, tail and elbows, plus a
few shell layers on the high setting only, subject to phone measurements.
The blockout has about 43k triangles per pose, and only one pose is drawn.

## Missing for the final model
| Asset | Needed for | Source |
|---|---|---|
| Sculpted, clean-topology mesh with UVs | Smooth deformation, texture detail | Artist |
| Colour, normal, roughness and fur-flow textures | Layered fur, skin, claws | Artist |
| Fur cards | Ruff, tail, elbows, crest | Artist |
| Facial shapes: blink, brow, snarl, cheek | Expression | Artist |
| Rig and skin weights | All animation | Part 2, refined by artist |
| Clips: idle, walk, run, jump start, rise, fall, land | Part 2 | Scripted in Blender |
| Clips: sprint, glide, climb, swim, groom, look around | Part 3 | Scripted, then artist polish |

## Blockout limits
Two separate static poses. No rig, UVs, textures, eyelids that close or mouth.
Fur is modelled relief and vertex colour.
