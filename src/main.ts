import './style.css';
import { startLoop } from './core/loop';
import { loadPreferences } from './core/preferences';
import { DebugOverlay } from './debug/overlay';
import { Game } from './game';
import { PlayerInput } from './input/playerInput';
import { createRenderer, keepSized } from './render/renderer';
import { setUpFullscreen } from './ui/fullscreen';
import { setUpSettings } from './ui/settingsPanel';
import { watchForUpdates } from './ui/updateNotice';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

async function start(): Promise<void> {
  const canvas = element<HTMLCanvasElement>('view');
  const debug = element('debug');
  watchForUpdates(element<HTMLButtonElement>('update'));
  const preferences = loadPreferences();
  const renderer = createRenderer(canvas);
  setUpFullscreen(element<HTMLButtonElement>('fullscreen'));

  const input = new PlayerInput({
    view: canvas,
    stickZone: element('stick-zone'),
    stickBase: element('stick'),
    stickKnob: element('knob'),
    main: element<HTMLButtonElement>('main'),
    low: element<HTMLButtonElement>('low'),
    top: element<HTMLButtonElement>('top'),
  }, preferences);

  const game = await Game.create(input, preferences);
  const overlay = new DebugOverlay(debug, renderer, game.character.view);
  game.prepare(renderer);
  game.resume();
  // The page may be closed for good any time after it is hidden.
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.save(); });
  const resize = keepSized(renderer, () => preferences.quality, (aspect, height) => game.resize(aspect, height));
  setUpSettings(element<HTMLButtonElement>('settings'), element<HTMLFormElement>('settings-panel'), canvas, debug, preferences, () => {
    game.setQuality(preferences.quality);
    resize();
  }, () => game.setTime(preferences.timeOfDay), () => game.goHome());

  element('loading').hidden = true;

  startLoop({
    step: (seconds) => game.step(seconds),
    render: (alpha, seconds) => {
      game.present(alpha, seconds);
      renderer.info.reset();
      game.draw(renderer);
    },
    measure: (intervalMs, cpuMs) => overlay.record(intervalMs, cpuMs),
  }, () => preferences.capFrames);
}

start().catch((error: unknown) => {
  console.error(error);
  const fatal = element('fatal');
  fatal.textContent = `Wildwood could not start: ${error instanceof Error ? error.message : String(error)}`;
  fatal.hidden = false;
});
