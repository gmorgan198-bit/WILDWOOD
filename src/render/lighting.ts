import { Color, DirectionalLight, FogExp2, HemisphereLight, type Scene, type Sphere, Vector3 } from 'three';
import { renderSettings } from '../data/settings';
import type { Daylight } from './daylight';

/** How far off the light that casts the shadows is, in metres. */
const AWAY = 29.6;

export interface Lighting {
  /** Takes on the light of the moment. `mist` is how many times thicker than usual the haze is here. */
  update(mist?: number): void;
  /** Keeps the small, sharp shadow area centred on the action. */
  follow(centre: Vector3): void;
  /** Whether what is in a sphere may cast a shadow in that area. */
  casts(sphere: Sphere): boolean;
  /** @param size dots across the shadow picture. @param extent half the width it covers. */
  setShadows(size: number, extent: number): void;
}

/** Low light through trees: one shadowed sun or moon, sky fill and haze. */
export function addLighting(scene: Scene, daylight: Daylight): Lighting {
  const haze = new Color();
  const fog = new FogExp2(haze);
  scene.background = haze;
  scene.fog = fog;

  const fill = new HemisphereLight();
  scene.add(fill);

  const sun = new DirectionalLight();
  sun.castShadow = true;
  sun.shadow.normalBias = 0.008;
  const frustum = sun.shadow.camera;
  frustum.near = 1;
  frustum.far = 60;
  scene.add(sun, sun.target);

  const update = (mist = 1): void => {
    const { colours, numbers } = daylight.now;
    haze.copy(colours.haze);
    fog.color.copy(haze);
    fog.density = numbers.density * mist;
    fill.color.copy(colours.sky);
    fill.groundColor.copy(colours.earth);
    fill.intensity = numbers.fill;
    sun.color.copy(colours.sun);
    sun.intensity = numbers.strength;
  };
  update();

  const ahead = daylight.uniforms.uSun.value;
  const [right, up, anchor, off] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let [texel, wide] = [1, 1];
  const setShadows = (size: number, extent: number): void => {
    texel = (extent * 2) / size;
    wide = extent;
    frustum.left = frustum.bottom = -extent;
    frustum.right = frustum.top = extent;
    frustum.updateProjectionMatrix();
    if (sun.shadow.mapSize.x === size) return;
    sun.shadow.mapSize.setScalar(size);
    // Made again at the new size when next needed.
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  };
  setShadows(renderSettings.shadowMapSize, renderSettings.shadowExtent);
  const from = new Vector3();
  return {
    update,
    casts({ center, radius }) {
      from.subVectors(center, sun.target.position);
      return Math.abs(from.dot(right)) < wide + radius && Math.abs(from.dot(up)) < wide + radius;
    },
    setShadows,
    follow(centre) {
      right.set(0, 1, 0).cross(ahead).normalize();
      up.copy(ahead).cross(right);
      // Move in whole shadow texels, or shadow edges crawl as the character moves. Counted from a
      // place near by, or the slow turning of the sun would make them crawl as well.
      anchor.copy(centre).divideScalar(8).round().multiplyScalar(8);
      off.copy(centre).sub(anchor);
      const snap = (axis: Vector3): number => Math.round(off.dot(axis) / texel) * texel;
      sun.target.position.copy(anchor)
        .addScaledVector(right, snap(right))
        .addScaledVector(up, snap(up))
        .addScaledVector(ahead, off.dot(ahead));
      sun.position.copy(sun.target.position).addScaledVector(ahead, AWAY);
    },
  };
}
