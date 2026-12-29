/** The creature's fur and face. Only for show: nothing in movement or animation may read this. Metres unless noted. */
export const creatureLook = {
  /** Where the head was built and which way it faced, from art/creature/shape.py. */
  head: { centre: [0, 0.35, 0.288], gaze: [0, -0.03, 1] },

  fur: {
    /** Length by the start of the bone's name, first match wins. The tail also grows by `tailGrowth` a bone. */
    length: {
      hips: 0.0095, spine: 0.0095, chest: 0.0135, neck: 0.024, head: 0.01, tail: 0.014, rudder: 0.02, ear: 0.0055, scapula: 0.009,
      upperArm: 0.009, foreArm: 0.0075, hand: 0.0035, fingers: 0.001, thigh: 0.0105, shin: 0.0085, foot: 0.0035, toes: 0.001,
    },
    tailGrowth: 0.0016,
    /** On the head: short on the muzzle, longer behind, and longest on the cheeks and under the jaw. */
    face: { muzzle: 0.0035, back: 0.011, cheek: 0.024, jaw: 0.014 },
    bib: 0.021,
    shortest: 0.0012,
    /** Hairs, and tufts of them, to a metre. */
    hairs: 1050, tufts: 400,
    /** Wet fur keeps this share of its height, and lies this much flatter. */
    wet: { height: 0.42, flat: 0.6 },
    /** How far the tips stir at rest, and what running adds, as a share of their length. */
    stir: { still: 0.05, running: 0.13, fullSpeed: 8 },
    /** All layers are drawn within this distance of the eye, then fewer, down to a share of them. */
    fullWithin: 1.2, fewest: 0.3,
    /** Skin with fur no longer than this is left as it is. */
    bare: 0.0016,
  },

  eye: {
    centre: [0.0285, 0.0085, 0.0365],
    /** Size of the pupil by night and by day, as a share of the eye. */
    pupil: { night: 0.64, day: 0.42 },
    glint: { night: 0.3, day: 0.8 },
  },
  /** Extra light from all round at night, so it can be found in the dark. A share of what is there. */
  nightLift: 0.9,
  nose: [0, -0.005, 0.0775],

  whiskers: {
    rows: 4, colour: 0xd9cfba,
    length: [0.05, 0.088], thickness: 0.0003,
    brows: 3, browLength: 0.036, browThickness: 0.00026,
  },
} as const;
