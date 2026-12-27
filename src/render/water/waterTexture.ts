import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils, RepeatWrapping } from 'three';

const SIZE = 256;

/** Smooth random hills that repeat exactly, `cells` to a side. */
function tilingNoise(cells: number, seed: number): (u: number, v: number) => number {
  let state = seed;
  const random = (): number => ((state = (state * 16807) % 2147483647) / 2147483647);
  const slopes = Array.from({ length: cells * cells }, () => { const a = random() * Math.PI * 2; return [Math.cos(a), Math.sin(a)] as const; });
  const corner = (ix: number, iy: number, fx: number, fy: number): number => {
    const [gx, gy] = slopes[(iy % cells) * cells + (ix % cells)] as readonly [number, number];
    return gx * fx + gy * fy;
  };
  return (u, v) => {
    const [x, y] = [u * cells, v * cells];
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - ix, y - iy];
    const [sx, sy] = [MathUtils.smootherstep(fx, 0, 1), MathUtils.smootherstep(fy, 0, 1)];
    return MathUtils.lerp(
      MathUtils.lerp(corner(ix, iy, fx, fy), corner(ix + 1, iy, fx - 1, fy), sx),
      MathUtils.lerp(corner(ix, iy + 1, fx, fy - 1), corner(ix + 1, iy + 1, fx - 1, fy - 1), sx), sy);
  };
}

/**
 * One repeating picture that all the water shares, made here so there is nothing to
 * download: red and green are the slope of ripples, blue is foam, alpha is caustics.
 */
export function createWaterTexture(): DataTexture {
  const [broad, middle, fine] = [tilingNoise(5, 11), tilingNoise(11, 23), tilingNoise(23, 37)];
  const [webA, webB, warp] = [tilingNoise(6, 41), tilingNoise(6, 53), tilingNoise(4, 67)];
  const height = new Float32Array(SIZE * SIZE);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [u, v] = [x / SIZE, y / SIZE];
      height[y * SIZE + x] = broad(u, v) + middle(u, v) * 0.5 + fine(u, v) * 0.22;
      // Bright threads where two sets of hills cross zero.
      const bend = warp(u, v) * 0.08;
      const [wu, wv] = [(u + bend + 1) % 1, (v - bend + 1) % 1];
      const thread = (1 - Math.min(Math.abs(webA(wu, wv)) * 4, 1)) ** 3 + (1 - Math.min(Math.abs(webB(wv, wu)) * 4, 1)) ** 3;
      const froth = 0.5 + middle(v, u) * 0.75 + fine(v, u) * 0.7 - Math.abs(broad(u, v)) * 0.35;
      data[(y * SIZE + x) * 4 + 2] = MathUtils.clamp(froth, 0, 1) * 255;
      data[(y * SIZE + x) * 4 + 3] = MathUtils.clamp(thread * 0.6, 0, 1) * 255;
    }
  }
  const at = (x: number, y: number): number => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)] ?? 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      data[i] = MathUtils.clamp(0.5 + (at(x - 1, y) - at(x + 1, y)) * 4.5, 0, 1) * 255;
      data[i + 1] = MathUtils.clamp(0.5 + (at(x, y - 1) - at(x, y + 1)) * 4.5, 0, 1) * 255;
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
