/** Tuning values. Behaviour lives elsewhere; numbers live here. */

export const loopSettings = {
  /** Simulation rate. Rendering interpolates between steps. */
  stepSeconds: 1 / 60,
  /** Longest gap simulated in one frame, so a stall can't snowball. */
  maxFrameSeconds: 0.1,
} as const;

export const renderSettings = {
  maxPixelRatio: 1.5,
  antialias: true,
  shadowMapSize: 2048,
  /** Half-width of the area around the origin that receives shadows, in metres. */
  shadowExtent: 7,
  exposure: 1,
} as const;

export const cameraSettings = {
  fovDegrees: 40,
  near: 0.05,
  far: 200,
  target: [0, 0.32, -0.1],
  startYaw: 0.75,
  startPitch: 0.2,
  startDistance: 1.9,
  minPitch: -0.12,
  maxPitch: 1.35,
  minDistance: 0.6,
  maxDistance: 14,
  /** Radians turned by dragging across the full screen height. */
  radiansPerScreenHeight: 3.2,
  /** Higher follows the finger more tightly. */
  damping: 14,
} as const;

/** Budget from CLAUDE.md. The overlay flags anything over it. */
export const budget = {
  drawCalls: 150,
  triangles: 500_000,
} as const;
