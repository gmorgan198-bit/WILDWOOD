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
  setUpSettings(element<HTMLButtonElement>('settings'), element<HTMLFormElement>('settings-panel'), debug, preferences);

  const input = new PlayerInput({
    view: canvas,
    stickZone: element('stick-zone'),
    stickBase: element('stick'),
    stickKnob: element('knob'),
    jump: element<HTMLButtonElement>('jump'),
    sprint: element<HTMLButtonElement>('sprint'),
    action: element<HTMLButtonElement>('action'),
    crouch: element<HTMLButtonElement>('crouch'),
  }, preferences);

  const game = await Game.create(input, preferences);
  const overlay = new DebugOverlay(debug, renderer, game.character.view);
  game.prepare(renderer);
  keepSized(renderer, (aspect, height) => game.resize(aspect, height));
  element('loading').hidden = true;

  startLoop({
    step: (seconds) => game.step(seconds),
    render: (alpha, seconds) => {
      game.present(alpha, seconds);
      renderer.info.reset();
      renderer.render(game.scene, game.camera.camera);
    },
    measure: (intervalMs, cpuMs) => overlay.record(intervalMs, cpuMs),
  });
}

start().catch((error: unknown) => {
  console.error(error);
  const fatal = element('fatal');
  fatal.textContent = `Wildwood could not start: ${error instanceof Error ? error.message : String(error)}`;
  fatal.hidden = false;
});
