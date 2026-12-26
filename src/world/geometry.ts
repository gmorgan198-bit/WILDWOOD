import { IcosahedronGeometry, PlaneGeometry } from 'three';
import { GROUND_SEGMENTS, GROUND_SIZE, groundHeight } from './layout';

/** Geometry used for both drawing and collision. */
export function createGroundGeometry(): PlaneGeometry {
  const geometry = new PlaneGeometry(GROUND_SIZE, GROUND_SIZE, GROUND_SEGMENTS, GROUND_SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    position.setY(i, groundHeight(position.getX(i), position.getZ(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createRockGeometry(): IcosahedronGeometry {
  return new IcosahedronGeometry(0.5, 1);
}
