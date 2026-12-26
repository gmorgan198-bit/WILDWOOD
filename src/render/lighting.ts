import { Color, DirectionalLight, FogExp2, HemisphereLight, type Scene } from 'three';
import { renderSettings } from '../data/settings';

/** Soft overcast-morning light: one shadowed sun, sky fill and haze. */
export function addLighting(scene: Scene): void {
  const haze = new Color(0x9fb0a6);
  scene.background = haze;
  scene.fog = new FogExp2(haze, 0.022);

  scene.add(new HemisphereLight(0xc4d4dc, 0x4a4030, 1.5));

  const sun = new DirectionalLight(0xffe6c0, 3.2);
  sun.position.set(14, 20, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(renderSettings.shadowMapSize);
  sun.shadow.normalBias = 0.008;
  const extent = renderSettings.shadowExtent;
  const frustum = sun.shadow.camera;
  frustum.left = -extent;
  frustum.right = extent;
  frustum.top = extent;
  frustum.bottom = -extent;
  frustum.near = 1;
  frustum.far = 60;
  scene.add(sun);
}
