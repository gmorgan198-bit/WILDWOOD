import { ACESFilmicToneMapping, PCFShadowMap, WebGLRenderer } from 'three';
import { renderSettings } from '../data/settings';

export function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: renderSettings.antialias,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = renderSettings.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Reset by hand once per frame, so the overlay counts every pass.
  renderer.info.autoReset = false;
  return renderer;
}

/** Matches the drawing buffer to the canvas, now and whenever it changes size. */
export function keepSized(renderer: WebGLRenderer, onResize: (aspect: number, pixels: number) => void): void {
  const canvas = renderer.domElement;
  const apply = (): void => {
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, renderSettings.maxPixelRatio));
    renderer.setSize(width, height, false);
    onResize(width / height, renderer.domElement.height);
  };
  new ResizeObserver(apply).observe(canvas);
  apply();
}
