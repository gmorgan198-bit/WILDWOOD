import { CustomToneMapping, PCFShadowMap, WebGLRenderer } from 'three';
import { type Quality, qualityLevels } from '../data/forest';
import { renderSettings } from '../data/settings';
import { installAtmosphere } from './forest/atmosphere';

export function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  installAtmosphere();
  const renderer = new WebGLRenderer({
    canvas,
    antialias: renderSettings.antialias,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = CustomToneMapping;
  renderer.toneMappingExposure = renderSettings.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Reset by hand once per frame, so the overlay counts every pass.
  renderer.info.autoReset = false;
  return renderer;
}

/** Matches the drawing buffer to the canvas, now and whenever it changes size. Returns a way to do it again. */
export function keepSized(renderer: WebGLRenderer, quality: () => Quality, onResize: (aspect: number, pixels: number) => void): () => void {
  const canvas = renderer.domElement;
  const apply = (): void => {
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, qualityLevels[quality()].pixelRatio));
    renderer.setSize(width, height, false);
    onResize(width / height, renderer.domElement.height);
  };
  new ResizeObserver(apply).observe(canvas);
  apply();
  return apply;
}
