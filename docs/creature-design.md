# Protagonist design

Status: approved with a big-cat influence, then rigged and animated. The name "Sorrel" is a working title.

## Identity
A solitary canopy hunter: a small climbing cat's power on a glider's frame. No
single real animal: the parts below should read as one plausible species.

| Feature | Design | Why |
|---|---|---|
| Silhouette | Long low body, heavy shoulders that ride high, tucked waist, rounded ears | Recognisable from behind, where the player mostly looks |
| Forked rudder tail | Slim furred tail ending in two feathered lobes | Signature. Steers in flight, balances on branches. Not a bushy squirrel tail |
| Autumn-leaf membranes | Bark-brown on top, glowing russet with leaf veins below | Hidden at rest, revealed when gliding |
| Lichen crest | Pale ridge from brow to shoulders | Can lift or flatten with mood |
| Rosette coat | Broken dark rings with warm centres, pale flecks on the spine | The big-cat nod, and camouflage in leaf light |
| Face | Broad short muzzle, whisker pads, tear lines, amber eyes, pale swept cheeks | Expressive without being cartoonish |
| Paws | Broad cat paws, but with an opposable thumb and hooked claws | Reads as a climber, grips vines and branches |

## Size (metres)
Head and body 0.55, back height 0.34, tail about 0.65, glide span about 0.65.
World scale is 1 unit to 1 metre.

## Palette
Bark `5d5044`, umber `382e28`, lichen `a3a48f`, cream `cdbfa3`,
russet `c4683a`, vein `7a3520`, amber `b8772a`.

## Movement character
Runs like a jungle cat: stalking walk, light trot, and a gallop whose back coils
and springs open each stride. Climbs like a monkey (next stages): hand over hand,
using the thumbs. Glides on the membranes, steering with the forked tail.

### What the motion is based on
Measured in real cats:
- Gallop: cheetahs take about 2.4 strides a second at 9 m/s and gain speed by
  reaching further ([Hudson 2012](https://doi.org/10.1242/jeb.066720)). The descent
  is caught by the forelegs first ([Bertram 2009](https://doi.org/10.1098/rsif.2008.0328)).
- Full gallop, 8.6 m/s: about 2.7 strides a second of 3.2 m.
- Top speed, 16 m/s: 3.3 strides a second of 4.8 m, close to a cheetah's 3.2 strides and
  5.3 m at 17 m/s (same study). He is far smaller, so each is nearly nine body lengths:
  true to a cheetah's rhythm rather than to his size.
- Take-off: about 0.15 s of drive, hip muscles before knee and ankle
  ([Zajac 1981](https://doi.org/10.1242/jeb.91.1.73)).

Measured in climbing primates. No measurements of climbing leopards were found:
- They climb slower than they walk and keep more limbs on
  ([Granatosky 2019](https://doi.org/10.1242/jeb.185702)). Here 2.8 paws hold on average.
- Forelimbs mostly pull, hindlimbs mostly push ([Hanna 2017](https://doi.org/10.1242/jeb.157628)).

Measured in small climbers on branches, according to PubMed. No measurements of leopards
on branches were found:
- Marmosets slow down, hold on longer and move more smoothly on thinner poles
  ([Young 2016](https://doi.org/10.1242/jeb.140939)), with shorter strides
  ([Young 2009](https://doi.org/10.1002/ajpa.20953)). They keep a paw down at all times
  on narrow ones ([Chadwell 2015](https://doi.org/10.1002/ajpa.22683)).
- Squirrels also slow down on thinner poles ([Dunham 2019](https://doi.org/10.1002/jez.2242)).
- Most mammals other than primates come down trunks head-first, slower and with more paws
  on ([Toussaint 2026](https://doi.org/10.7554/eLife.108268)). Aye-ayes do too, with their
  weight held back ([Kivell 2010](https://doi.org/10.1242/jeb.040014)).

Judgement, not measured, on branches: the speeds and thicknesses, the pull-up, turning
round, crouch and crawl poses, tail use, landing footfalls and the aim help.

Measured in gliding and swinging mammals, according to PubMed:
- Flying squirrels hold a steep body angle, 35 to 54 degrees to the air
  ([Bishop 2006](https://doi.org/10.1242/jeb.02062)), and never settle into a steady glide
  ([Bahlman 2013](https://doi.org/10.1098/rsif.2012.0794)).
- They turn by banking and by using left and right limbs differently
  ([Bishop 2008](https://doi.org/10.1002/jez.447)).
- Colugos tip up to brake before landing, which softens it
  ([Byrnes 2008](https://doi.org/10.1098/rspb.2007.1684)).
- Swinging gibbons lose energy mostly at the catch, and cut that by changing how far the body
  hangs from the hand ([Usherwood 2003](https://doi.org/10.1242/jeb.00306)).

Judgement, not measured, in the air: speeds and how flat it glides (flatter than a squirrel's
short glides, so gaps can be crossed), the tail as a rudder, the vine grip and leg kick, landing help.

Judgement, not measured: walk and trot cadence, flight poses, landing timing. In
climbing: speeds and rhythm, the bounding scramble, how a trunk is caught, the twist
off it, the tail, and which paw follows which.

### Swimming
Measured in animals, according to PubMed:
- A dog's paddle is a changed land gait. The pull is about a third of the stroke, shorter than the
  recovery, with toes spread in the pull and closed after it ([Fish 2021](https://doi.org/10.1002/ar.24396)).
  The paddle clip uses 34% and the same paw shapes.
- Muskrats and ferrets go faster mostly by lengthening the stroke, not hurrying it
  ([Fish 1984](https://doi.org/10.1242/jeb.110.1.183),
  [Fish and Baudinette 2008](https://doi.org/10.1016/j.cbpa.2006.06.019)).
- Swimming at the surface costs more than swimming under it, partly from making waves. Sea otters keep
  below 0.8 m/s on the surface and reach 1.39 m/s submerged ([Williams 1989](https://doi.org/10.1007/BF00616753)).
  So the creature is faster under water.

Judgement: the speeds themselves (1.6 and 2.4 m/s on the surface, 2.3 and 3.8 under it) are well above
those animals, to suit play. So are the stroke rate, the wave down the back, folded forelegs under
water, the tail's sideways scull, the 28 seconds to dry and the height of the leap out.

## Membranes
- Main sheet: flank to a cartilage spur behind the wrist, back to the ankle.
- Front web: neck to wrist, for steering.
- Rebuilt from the skeleton every frame (`src/character/animation/membrane.ts`),
  not skinned. It stays attached in any pose, pleats when folded, billows with
  airflow and fills more on the outside of a turn.
- `spread` runs from 0 folded to 1 full. Leaps use part of it, gliding all.
- In a glide the sheet hollows upwards with the lift it carries, deeper when braking, uneven in a
  turn, and its edge flutters with speed.

## Rig
40 bones, all resting unrotated so X is pitch, Y yaw and Z roll. The final model
must keep these bone names and rest positions.
Layers run in order: clips, spine and head and tail and ears and blink, body
tilt, foot placement or bark grip, vine grip, tail kept off bark, membranes. Gameplay never reads the animation.

## Budget
Final model: 35k triangles close up, with 15k and 5k LODs, 4 materials or fewer,
2K textures as KTX2. Fur: textured fur cards at ruff, tail and elbows, plus a
few shell layers on the high setting only, subject to phone measurements.
The stand-in has about 32k triangles, one 1K texture, and is 1.9 MB with 32 clips.

## Missing for the final model
| Asset | Needed for | Source |
|---|---|---|
| Sculpted, clean-topology mesh with UVs | Smooth deformation, texture detail | Artist |
| Colour, normal, roughness and fur-flow textures | Layered fur, skin, claws | Artist |
| Fur cards | Ruff, tail, elbows, crest | Artist |
| Facial shapes: blink, brow, snarl, cheek | Expression | Artist |
| Refined skin weights and corrective shapes | Shoulders and hips at full stretch | Artist |
| Clips: hanging, shaking dry, groom | Their own stages | Scripted, then artist polish |
| Polish of idle, walk, jog, sprint, charge, launch, bound, leap, fall, land | Personality | Artist |

## Stand-in limits
Fur is layered over a painted texture, with no fur cards. The mouth does
not open. Blinking is the only facial movement. Expressions need the final model.
