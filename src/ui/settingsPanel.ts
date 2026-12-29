import type { TimeOfDay } from '../data/daylight';
import type { Quality } from '../data/forest';
import { type Preferences, savePreferences } from '../core/preferences';

/** Binds the settings form to preferences. Changes apply at once. */
export function setUpSettings(
  toggle: HTMLButtonElement, form: HTMLFormElement, view: HTMLElement, overlay: HTMLElement, preferences: Preferences, onQuality: () => void, onTime: () => void,
  /** Goes back to the start. False when it can't from here. */
  onHome: () => boolean,
): void {
  const input = (name: string): HTMLInputElement => form.elements.namedItem(name) as HTMLInputElement;
  const ranges = ['lookSensitivity', 'stickSensitivity', 'cameraDistance'] as const;
  const switches = ['invertLook', 'autoFollow', 'capFrames', 'homeLights'] as const;

  const quality = form.elements.namedItem('quality') as HTMLSelectElement;
  const time = form.elements.namedItem('timeOfDay') as HTMLSelectElement;

  const show = (): void => {
    for (const name of ranges) input(name).value = String(preferences[name]);
    for (const name of switches) input(name).checked = preferences[name];
    quality.value = preferences.quality;
    time.value = preferences.timeOfDay;
    input('debug').checked = !overlay.hidden;
  };
  form.addEventListener('input', () => {
    for (const name of ranges) preferences[name] = Number(input(name).value);
    for (const name of switches) preferences[name] = input(name).checked;
    overlay.hidden = !input('debug').checked;
    if (preferences.quality !== quality.value) {
      preferences.quality = quality.value as Quality;
      onQuality();
    }
    if (preferences.timeOfDay !== time.value) {
      preferences.timeOfDay = time.value as TimeOfDay;
      onTime();
    }
    savePreferences(preferences);
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  const open = (on: boolean): void => {
    // Pinching also changes the distance, so refresh on opening.
    if (on) show();
    home.textContent = label;
    form.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
  };
  const home = input('goHome') as unknown as HTMLButtonElement;
  const label = home.textContent;
  home.addEventListener('click', () => {
    if (onHome()) open(false);
    else home.textContent = 'Stand on the ground first';
  });
  toggle.addEventListener('click', () => open(form.hidden === true));
  // Touching the forest goes back to the game.
  view.addEventListener('pointerdown', () => { if (!form.hidden) open(false); });
}
