/** Tuning values. Behaviour lives elsewhere; numbers live here. */

export const loopSettings = {
  /** Simulation rate. Rendering interpolates between steps. */
  stepSeconds: 1 / 60,
  /** Longest gap simulated in one frame, so a stall can't snowball. */
  maxFrameSeconds: 0.1,
  /** About how many frames are drawn a second, unless the player asks for as many as the screen can show. */
  cappedRate: 60,
} as const;

export const renderSettings = {
  antialias: true,
  shadowMapSize: 2048,
  /** Half-width of the area around the origin that receives shadows, in metres. */
  shadowExtent: 7,
  exposure: 1,
} as const;

export const cameraSettings = {
  fovDegrees: 52,
  /** Extra degrees of view at a full sprint. */
  sprintFov: 7,
  /** And more again when flat out. */
  chargeFov: 8,
  /** And at top speed. */
  boltFov: 3,
  near: 0.05,
  far: 200,
  /** Point above the character's feet that the camera looks at. */
  focusHeight: 0.42,
  startPitch: 0.24,
  minPitch: -0.25,
  maxPitch: 1.3,
  minDistance: 1,
  maxDistance: 5,
  /** Radians turned by dragging across the full screen height, at sensitivity 1. */
  radiansPerScreenHeight: 3.2,
  /** Higher sticks closer to the character. */
  followDamping: 16,
  /** However fast it goes, the camera trails no further behind than this, in metres. */
  mostBehind: 0.6,
  heightDamping: 8,
  returnDamping: 5,
  collisionRadius: 0.12,
  /** Automatic turn behind the character: seconds after the last touch, and rate. */
  followDelay: 1.1,
  followRate: 1.5,
} as const;
