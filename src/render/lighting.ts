import { Color, DirectionalLight, FogExp2, HemisphereLight, type Scene, Vector3 } from 'three';
import { renderSettings } from '../data/settings';

const SUN_OFFSET = new Vector3(14, 20, 9);

export interface Lighting {
  /** Keeps the small, sharp shadow area centred on the action. */
  follow(centre: Vector3): void;
}

/** Soft overcast-morning light: one shadowed sun, sky fill and haze. */
export function addLighting(scene: Scene): Lighting {
  const haze = new Color(0x9fb0a6);
  scene.background = haze;
  scene.fog = new FogExp2(haze, 0.022);

  scene.add(new HemisphereLight(0xc4d4dc, 0x4a4030, 1.5));

  const sun = new DirectionalLight(0xffe6c0, 3.2);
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
