import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping, Vector3 } from 'three';
import { creatureLook } from '../../data/creatureLook';

const centre = new Vector3(...creatureLook.head.centre);
const ahead = new Vector3(...creatureLook.head.gaze).normalize();
const left = new Vector3(1, 0, 0);
const up = new Vector3().crossVectors(ahead, left);

/** A place on the head as it was built: left, up, and along the muzzle. */
export function onHead(x: number, y: number, z: number): Vector3 {
  return centre.clone().addScaledVector(left, x).addScaledVector(up, y).addScaledVector(ahead, z);
}

/** The other way round. Writes into `out`. */
export function fromHead(place: Vector3, out: Vector3): Vector3 {
  out.copy(place).sub(centre);
  return out.set(out.dot(left), out.dot(up), out.dot(ahead));
}

export const real = (n: number): string => n.toFixed(6);
export const vec3 = (v: Vector3): string => `vec3(${real(v.x)}, ${real(v.y)}, ${real(v.z)})`;

/** Repeatable numbers of its own, so that the look never uses up those that play draws. */
export function numbers(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}

const SIZE = 32;

function createCloud(): Data3DTexture {
  const next = numbers(11);
  const texture = new Data3DTexture(Uint8Array.from({ length: SIZE ** 3 }, () => next() * 255), SIZE, SIZE, SIZE);
  texture.format = RedFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Soft noise, 0..1, that varies about once for each unit of `p`. */
export const cloud = { value: createCloud() };
export const CLOUD = /* glsl */ `
  uniform highp sampler3D uCloud;
  float cloudy(vec3 p) { return texture(uCloud, p / ${real(SIZE)}).r; }`;
