/** Protagonist appearance. Gameplay code must not depend on anything here. */
export const creatureConfig = {
  modelUrl: 'assets/creature-blockout.glb',
  /** Node names in the GLB, with the label shown on the pose button. */
  poses: [
    { node: 'Standing', label: 'Standing' },
    { node: 'Gliding', label: 'Gliding' },
  ],
  membrane: {
    material: 'Membrane',
    /** Share of light that glows through the skin when seen from below. */
    translucency: 0.45,
  },
} as const;
