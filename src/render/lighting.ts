import { Color, DirectionalLight, FogExp2, HemisphereLight, type Scene, Vector3 } from 'three';
import { forestConfig, SUN } from '../data/forest';
import { renderSettings } from '../data/settings';

const SUN_OFFSET = SUN.clone().multiplyScalar(1.3);

export interface Lighting {
  /** Keeps the small, sharp shadow area centred on the action. */
  follow(centre: Vector3): void;
}

/** Low morning sun through trees: one shadowed sun, cool sky fill and haze. */
export function addLighting(scene: Scene): Lighting {
  const { light } = forestConfig;
  const haze = new Color(forestConfig.haze.colour);
  scene.background = haze;
  scene.fog = new FogExp2(haze, forestConfig.haze.density);

  scene.add(new HemisphereLight(light.sky, light.earth, light.fill));

  const sun = new DirectionalLight(light.sun, light.strength);
  sun.position.copy(SUN_OFFSET);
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
  scene.add(sun, sun.target);

  // Move in whole shadow texels, or shadow edges crawl as the character moves.
  const ahead = SUN_OFFSET.clone().normalize();
  const right = new Vector3(0, 1, 0).cross(ahead).normalize();
  const up = ahead.clone().cross(right);
  const texel = (extent * 2) / renderSettings.shadowMapSize;
  return {
    follow(centre) {
      const snap = (axis: Vector3): number => Math.round(centre.dot(axis) / texel) * texel;
      sun.target.position
        .set(0, 0, 0)
        .addScaledVector(right, snap(right))
        .addScaledVector(up, snap(up))
        .addScaledVector(ahead, centre.dot(ahead));
      sun.position.copy(sun.target.position).add(SUN_OFFSET);
    },
  };
}
