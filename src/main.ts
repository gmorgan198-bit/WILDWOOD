import './style.css';
import { Scene } from 'three';
import { CreatureModel } from './character/creatureModel';
import { startLoop } from './core/loop';
import { DebugOverlay } from './debug/overlay';
import { TouchLook } from './input/touchLook';
import { addLighting } from './render/lighting';
import { OrbitCamera } from './render/orbitCamera';
import { createRenderer, keepSized } from './render/renderer';
import { setUpFullscreen } from './ui/fullscreen';
import { setUpPoseButton } from './ui/poseButton';
import { addTestScene } from './world/testScene';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

async function addCreature(scene: Scene): Promise<void> {
  const creature = await CreatureModel.load();
  scene.add(creature.root);
  setUpPoseButton(element<HTMLButtonElement>('pose'), creature);
}

function showFatal(error: unknown): void {
  console.error(error);
  const fatal = element('fatal');
  fatal.textContent = `Wildwood could not start: ${error instanceof Error ? error.message : String(error)}`;
  fatal.hidden = false;
}

function start(): void {
  const canvas = element<HTMLCanvasElement>('view');
  const renderer = createRenderer(canvas);
  const orbit = new OrbitCamera();
  const look = new TouchLook(canvas);
  const overlay = new DebugOverlay(element('debug'), renderer);
  const scene = new Scene();
  addLighting(scene);
  const world = addTestScene(scene);
  addCreature(scene).catch(showFatal);

  setUpFullscreen(element<HTMLButtonElement>('fullscreen'));
  keepSized(renderer, (aspect) => orbit.resize(aspect));

  startLoop({
    step: (stepSeconds) => world.step(stepSeconds),
    render: (alpha, frameSeconds) => {
      world.interpolate(alpha);
      orbit.update(look.consume(), frameSeconds);
      renderer.info.reset();
      renderer.render(scene, orbit.camera);
    },
    measure: (intervalMs, cpuMs) => overlay.record(intervalMs, cpuMs),
  });
}

try {
  start();
} catch (error) {
  showFatal(error);
}
