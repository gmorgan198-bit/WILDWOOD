import { looks, type TimeOfDay } from '../data/daylight';
import { type Quality, qualityLevels } from '../data/forest';

/** Player preferences, kept on the device. */
export interface Preferences {
  lookSensitivity: number;
  stickSensitivity: number;
  cameraDistance: number;
  invertLook: boolean;
  /** Camera drifts back behind the character while moving. */
  autoFollow: boolean;
  /** How much detail is drawn. */
  quality: Quality;
  /** Draws no more than 60 frames a second, which keeps the phone cooler. */
  capFrames: boolean;
  /** Whether lights come to lead a resting creature home. */
  homeLights: boolean;
  /** Whether the day goes by, or stays at one time. */
  timeOfDay: TimeOfDay;
}

const KEY = 'wildwood.preferences';
const DEFAULTS: Preferences = {
  lookSensitivity: 1,
  stickSensitivity: 1,
  cameraDistance: 2.1,
  invertLook: false,
  autoFollow: true,
  quality: 'medium',
  capFrames: true,
  homeLights: true,
  timeOfDay: 'moving',
};

export function loadPreferences(): Preferences {
  const loaded: Preferences = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const key of Object.keys(DEFAULTS) as (keyof Preferences)[]) {
      if (typeof saved[key] === typeof DEFAULTS[key]) Object.assign(loaded, { [key]: saved[key] });
    }
  } catch {
    // Storage can be blocked or corrupt. Defaults are fine.
  }
  if (!(loaded.quality in qualityLevels)) loaded.quality = DEFAULTS.quality;
  if (!(loaded.timeOfDay in looks)) loaded.timeOfDay = DEFAULTS.timeOfDay;
  return loaded;
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences));
  } catch {
    // Still applies for this visit.
  }
}
