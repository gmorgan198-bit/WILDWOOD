import { type Preferences, savePreferences } from '../core/preferences';

/** Binds the settings form to preferences. Changes apply at once. */
export function setUpSettings(
  toggle: HTMLButtonElement, form: HTMLFormElement, overlay: HTMLElement, preferences: Preferences,
): void {
  const input = (name: string): HTMLInputElement => form.elements.namedItem(name) as HTMLInputElement;
  const ranges = ['lookSensitivity', 'stickSensitivity', 'cameraDistance'] as const;
  const switches = ['invertLook', 'autoFollow'] as const;

  const show = (): void => {
    for (const name of ranges) input(name).value = String(preferences[name]);
    for (const name of switches) input(name).checked = preferences[name];
    input('debug').checked = !overlay.hidden;
  };
  form.addEventListener('input', () => {
    for (const name of ranges) preferences[name] = Number(input(name).value);
    for (const name of switches) preferences[name] = input(name).checked;
    overlay.hidden = !input('debug').checked;
    savePreferences(preferences);
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  toggle.addEventListener('click', () => {
    // Pinching also changes the distance, so refresh on opening.
    if (form.hidden) show();
    form.hidden = !form.hidden;
    toggle.setAttribute('aria-expanded', String(!form.hidden));
  });
}
