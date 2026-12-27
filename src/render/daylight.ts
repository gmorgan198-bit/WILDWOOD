import { Color, type IUniform, MathUtils, Vector2, Vector3 } from 'three';
import { daylightConfig as config, type Look, type LookName, looks, type TimeOfDay } from '../data/daylight';

/** Values that follow the sun, shared by every shader that needs them. */
export interface DaylightUniforms {
  [name: string]: IUniform;
  /** Towards the sun or moon, and how far a shadow falls for each metre up. */
  uSun: { value: Vector3 };
  uSlant: { value: Vector2 };
  /** 1 with the sun or moon out, 0 as one takes over from the other. */
  uLit: { value: number };
  uHazeGlow: { value: Color };
  uZenith: { value: Color };
  uFarTrees: { value: Color };
  uDisc: { value: Color };
  uStars: { value: number };
  uMoon: { value: number };
  uBeam: { value: Color };
  uBeamStrength: { value: number };
  uAirLight: { value: Color };
  uGlint: { value: Color };
  uPale: { value: Color };
  uDust: { value: Color };
  /** Share of the fireflies that are out, and how bright they are. */
  uFlies: { value: Vector2 };
  /** Light on falling leaves: from the sun, the sky and the earth. */
  uLeafSun: { value: Color };
  uLeafSky: { value: Color };
  uLeafEarth: { value: Color };
}

const { lerp } = MathUtils;
const RADIANS = Math.PI / 180;

/** Leaves in the air were coloured by hand in the morning. Other times change them by as much as the light changes. */
const leafLight = { sun: new Color(1, 0.76, 0.44), sky: new Color(0.5, 0.61, 0.56), earth: new Color(0.09, 0.09, 0.028) };
const first = looks.morning.light;
const compared = (hex: number, strength: number, was: number, had: number): Color => {
  const [now, then] = [new Color(hex), new Color(was)];
  return new Color(now.r / then.r, now.g / then.g, now.b / then.b).multiplyScalar(strength / had);
};

/** A look with every colour ready to mix. */
function ready({ haze, sky, light, shafts, air, water, motes, awake }: Look) {
  const colour = (parts: readonly number[], strength = 1): Color => new Color().fromArray(parts).multiplyScalar(strength);
  return {
    colours: {
      haze: new Color(haze.colour), hazeGlow: colour(haze.glow, haze.glowStrength), zenith: colour(sky.zenith), farTrees: colour(sky.trees), disc: colour(sky.disc),
      sun: new Color(light.sun), sky: new Color(light.sky), earth: new Color(light.earth), beam: colour(shafts.colour), air: colour(air.colour, air.strength * light.strength),
      glint: colour(water.glint), pale: colour(water.pale), dust: colour(motes.dust),
      leafSun: compared(light.sun, light.strength, first.sun, first.strength).multiply(leafLight.sun).multiplyScalar(first.strength / Math.PI),
      leafSky: compared(light.sky, light.fill, first.sky, first.fill).multiply(leafLight.sky).multiplyScalar(first.fill / Math.PI),
      leafEarth: compared(light.earth, light.fill, first.earth, first.fill).multiply(leafLight.earth).multiplyScalar(first.fill / Math.PI),
    },
    numbers: { density: haze.density, strength: light.strength, fill: light.fill, beam: shafts.strength, stars: sky.stars, flies: motes.flies, fly: motes.fly, awake },
  };
}
type Ready = ReturnType<typeof ready>;

/** What a list of times and values gives at a minute between two of them. */
function along(list: readonly (readonly number[])[], minute: number): number[] {
  const next = list.findIndex(([at]) => (at as number) > minute);
  if (next === 0) return (list[0] as readonly number[]).slice(1);
  if (next < 0) return (list[list.length - 1] as readonly number[]).slice(1);
  const [a, b] = [list[next - 1], list[next]] as [readonly number[], readonly number[]];
  const part = (minute - (a[0] as number)) / ((b[0] as number) - (a[0] as number));
  return a.slice(1).map((value, i) => lerp(value, b[i + 1] as number, part));
}

/** The time of day, and all the light that follows from it. Everything lit reads this; nothing else keeps time. */
export class Daylight {
  /** Minutes since first light. */
  minute: number = config.peak.morning;
  /** Goes up whenever the light changes. */
  changes = 0;
  /** The looks on either side of now, and how far it is from one to the other. */
  between: { from: LookName; to: LookName; part: number } = { from: 'morning', to: 'morning', part: 0 };
  readonly now: Ready = ready(looks.morning);
  readonly uniforms: DaylightUniforms = {
    uSun: { value: new Vector3() }, uSlant: { value: new Vector2() }, uLit: { value: 1 }, uHazeGlow: { value: new Color() }, uZenith: { value: new Color() },
    uFarTrees: { value: new Color() }, uDisc: { value: new Color() }, uStars: { value: 0 }, uMoon: { value: 0 }, uBeam: { value: new Color() },
    uBeamStrength: { value: 0 }, uAirLight: { value: new Color() }, uGlint: { value: new Color() }, uPale: { value: new Color() }, uDust: { value: new Color() },
    uFlies: { value: new Vector2() }, uLeafSun: { value: new Color() }, uLeafSky: { value: new Color() }, uLeafEarth: { value: new Color() },
  };
  private readonly looks = Object.fromEntries(Object.entries(looks).map(([name, look]) => [name, ready(look)])) as Record<LookName, Ready>;
  private moving = true;

  constructor() {
    this.set(this.minute);
  }

  /** Follows the clock from wherever it is, or stays at one time. */
  keep(time: TimeOfDay): void {
    this.moving = time === 'moving';
    if (time !== 'moving') this.set(config.peak[time]);
  }

  update(seconds: number): void {
    // After a pause the day carries on from where it was.
    if (this.moving) this.set(this.minute + Math.min(seconds, 0.1) / 60);
  }

  set(minute: number): void {
    this.minute = MathUtils.euclideanModulo(minute, config.minutes);
    this.changes++;
    this.mix();
    this.aim();
  }

  private mix(): void {
    const { now, uniforms: u } = this;
    // The first look also comes round again at the end of the list.
    const at = this.minute < config.peak.dawn ? this.minute + config.minutes : this.minute;
    const next = Math.max(config.looks.findIndex(([when]) => when > at), 1);
    const [[start, from], [end, to]] = [config.looks[next - 1], config.looks[next]] as [readonly [number, LookName], readonly [number, LookName]];
    const part = (at - start) / (end - start);
    this.between = { from, to, part };
    const [a, b] = [this.looks[from], this.looks[to]];
    for (const key of Object.keys(now.colours) as (keyof Ready['colours'])[]) now.colours[key].lerpColors(a.colours[key], b.colours[key], part);
    for (const key of Object.keys(now.numbers) as (keyof Ready['numbers'])[]) now.numbers[key] = lerp(a.numbers[key], b.numbers[key], part);

    const lit = along(config.strength, this.minute)[0] as number;
    const { colours, numbers } = now;
    numbers.strength *= lit;
    // The afterglow: with neither sun nor moon, the sky gives more, so it is never too dark to play.
    numbers.fill *= lerp(config.afterglow, 1, lit);
    u.uLit.value = lit;
    u.uHazeGlow.value.copy(colours.hazeGlow).multiplyScalar(lit);
    u.uZenith.value.copy(colours.zenith);
    u.uFarTrees.value.copy(colours.farTrees);
    u.uDisc.value.copy(colours.disc).multiplyScalar(this.moonlit ? 0 : lit);
    u.uMoon.value = this.moonlit ? lit : 0;
    u.uStars.value = numbers.stars;
    u.uBeam.value.copy(colours.beam);
    u.uBeamStrength.value = numbers.beam * lit;
    u.uAirLight.value.copy(colours.air).multiplyScalar(lit);
    u.uGlint.value.copy(colours.glint).multiplyScalar(lit);
    u.uPale.value.copy(colours.pale);
    u.uDust.value.copy(colours.dust).multiplyScalar(lit);
    u.uFlies.value.set(numbers.flies, numbers.fly);
    u.uLeafSun.value.copy(colours.leafSun).multiplyScalar(lit);
    u.uLeafSky.value.copy(colours.leafSky).multiplyScalar(lerp(config.afterglow, 1, lit));
    u.uLeafEarth.value.copy(colours.leafEarth);
  }

  private get moonlit(): boolean {
    return this.minute >= config.moon[0][0];
  }

  private aim(): void {
    const [round, up] = along(this.moonlit ? config.moon : config.sun, this.minute) as [number, number];
    const { uSun: { value: sun }, uSlant: { value: slant } } = this.uniforms;
    const flat = Math.cos(up * RADIANS);
    sun.set(Math.sin(round * RADIANS) * flat, Math.sin(up * RADIANS), Math.cos(round * RADIANS) * flat);
    slant.set(sun.x / sun.y, sun.z / sun.y);
  }
}
