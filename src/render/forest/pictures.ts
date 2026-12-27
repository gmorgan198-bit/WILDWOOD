import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';
import { seededRandom } from '../../world/layout';

/** Every picture in the forest is drawn here in code when the game starts. No files, no licences. */

const SIZE = 1024;
/** Where each plant part is on the leaf picture: left, top, width, height, as shares of it. */
export const LEAF = {
  frond: [0, 0, 0.25, 1], bough: [0.25, 0, 0.375, 0.5], spray: [0.625, 0, 0.375, 0.5],
  hanging: [0.25, 0.5, 0.25, 0.5], sorrel: [0.5, 0.5, 0.25, 0.25], broad: [0.75, 0.5, 0.25, 0.5], twig: [0.5, 0.75, 0.25, 0.25],
} as const;
export type LeafPart = keyof typeof LEAF;

const { lerp } = MathUtils;

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const made = document.createElement('canvas');
  made.width = made.height = size;
  const pen = made.getContext('2d');
  if (!pen) throw new Error('This browser cannot draw the forest textures');
  return [made, pen];
}

function finished(source: HTMLCanvasElement, wrap: boolean): CanvasTexture {
  const texture = new CanvasTexture(source);
  texture.colorSpace = SRGBColorSpace;
  if (wrap) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export function createLeafPicture(): CanvasTexture {
  const [source, pen] = canvas(SIZE);
  const random = seededRandom(23);
  const between = (from: number, to: number): number => lerp(from, to, random());
  const green = (light: number, warm = 0): string => `hsl(${between(82, 106) - warm * 32} ${between(46, 62)}% ${light}%)`;
  /** A pointed leaf from one place to another, with a paler rib. */
  const leaf = (x: number, y: number, angle: number, long: number, wide: number, light: number, warm = 0): void => {
    pen.save();
    pen.translate(x, y);
    pen.rotate(angle);
    pen.fillStyle = green(light, warm);
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.bezierCurveTo(long * 0.2, -wide, long * 0.7, -wide * 0.8, long, 0);
    pen.bezierCurveTo(long * 0.7, wide * 0.8, long * 0.2, wide, 0, 0);
    pen.fill();
    pen.strokeStyle = green(light + 4, warm);
    pen.lineWidth = Math.max(wide * 0.13, 0.8);
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.lineTo(long * 0.92, 0);
    pen.stroke();
    pen.restore();
  };
  const stem = (points: readonly [number, number][], wide: number, colour: string): void => {
    pen.strokeStyle = colour;
    pen.lineWidth = wide;
    pen.lineCap = pen.lineJoin = 'round';
    pen.beginPath();
    points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    pen.stroke();
  };
  const inside = (part: LeafPart, draw: (width: number, height: number) => void): void => {
    const [left, top, width, height] = LEAF[part].map((n) => n * SIZE) as [number, number, number, number];
    pen.save();
    pen.beginPath();
    pen.rect(left + 3, top + 3, width - 6, height - 6);
    pen.clip();
    pen.translate(left, top);
    draw(width, height);
    pen.restore();
  };

  // Sword fern: narrow leaflets close together, longest a third of the way up. Root at the bottom.
  inside('frond', (w, h) => {
    const pairs = 40;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1);
      const y = h * lerp(0.95, 0.02, t);
      const long = w * 0.47 * Math.min(1, 0.35 + t * 2.4) * (1 - Math.max(t - 0.3, 0) ** 1.6 * 1.55);
      for (const side of [-1, 1]) leaf(w / 2, y, side > 0 ? -0.24 - t * 0.35 : Math.PI + 0.24 + t * 0.35, Math.max(long, 9) * between(0.93, 1.03), 10.5 * (1 - t * 0.45), between(27, 36) + t * 5);
    }
    stem([[w / 2, h], [w / 2, h * 0.03]], 4, 'hsl(70 32% 36%)');
  });
  // Conifer bough: twigs off a main stem, each lined with flat needles. Root at the left.
  inside('bough', (w, h) => {
    const twig = (x: number, y: number, angle: number, long: number): void => {
      const count = Math.round(long / 6);
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const [px, py] = [x + Math.cos(angle) * long * t, y + Math.sin(angle) * long * t];
        for (const side of [-1, 1]) leaf(px, py, angle + side * between(0.7, 1.05), between(17, 25) * (1 - t * 0.45), 3.4, between(17, 29));
      }
      stem([[x, y], [x + Math.cos(angle) * long, y + Math.sin(angle) * long]], 2.4, 'hsl(35 30% 21%)');
    };
    for (let i = 0; i < 15; i++) {
      const t = i / 14;
      const side = i % 2 ? 1 : -1;
      twig(w * lerp(0.05, 0.86, t), h * 0.5, side * between(0.6, 0.95) * (1 - t * 0.55), h * between(0.4, 0.53) * (1 - t * 0.55) * Math.min(1, 0.55 + t * 2));
    }
    twig(w * 0.02, h * 0.5, 0, w * 0.95);
    stem([[0, h / 2], [w * 0.7, h / 2]], 6, 'hsl(28 28% 19%)');
  });
  // Broad leaves on a branching twig, for the climbing trees. Root at the left.
  inside('spray', (w, h) => {
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const [x, y] = [w * lerp(0.04, 0.7, t), h * (0.5 + Math.sin(t * 4) * 0.03)];
      const angle = (i % 2 ? 1 : -1) * between(0.55, 0.95) * (1 - t * 0.4);
      const long = w * between(0.26, 0.36) * (1 - t * 0.35);
      stem([[x, y], [x + Math.cos(angle) * long, y + Math.sin(angle) * long]], 3, 'hsl(35 30% 24%)');
      for (let k = 0; k < 6; k++) {
        const u = 0.2 + k * 0.16;
        leaf(x + Math.cos(angle) * long * u, y + Math.sin(angle) * long * u, angle + (k % 2 ? 1 : -1) * between(0.4, 1), between(44, 62), between(12, 17), between(24, 38), random() * 0.25);
      }
    }
    stem([[0, h / 2], [w * 0.75, h * 0.5]], 5, 'hsl(30 28% 20%)');
  });
  // Moss hanging in strands from the top edge.
  inside('hanging', (w, h) => {
    for (let i = 0; i < 120; i++) {
      const x = between(0.08, 0.92);
      const long = h * between(0.25, 0.95) * (0.25 + 0.75 * Math.sin(x * 11 + 1) ** 2) * (1 - (2 * x - 1) ** 4);
      const light = between(11, 24);
      pen.strokeStyle = `hsl(${between(64, 80)} ${between(30, 42)}% ${light}%)`;
      pen.lineWidth = between(1.5, 4);
      pen.beginPath();
      pen.moveTo(x * w, 0);
      pen.bezierCurveTo(x * w + between(-14, 14), long * 0.4, x * w + between(-18, 18), long * 0.7, x * w + between(-12, 12), long);
      pen.stroke();
      for (let k = 0; k < 6; k++) leaf(x * w + between(-9, 9), long * between(0.05, 0.95), between(0.7, 2.4), between(8, 15), 2.6, light + 3, 0.6);
    }
  });
  // Clover-like sorrel, from above.
  inside('sorrel', (w, h) => {
    for (let i = 0; i < 15; i++) {
      const [x, y, size, turn, light] = [between(0.16, 0.84) * w, between(0.16, 0.84) * h, between(23, 34), random() * 7, between(25, 40)];
      for (let k = 0; k < 3; k++) leaf(x, y, turn + k * 2.094, size, size * 0.56, light);
    }
  });
  // One large leafy stem: understorey shrubs. Root at the bottom.
  inside('broad', (w, h) => {
    for (const [lean, reach] of [[-0.42, 0.8], [0.42, 0.78], [0, 0.93]] as const) {
      const steps = 8;
      const spot = (t: number): [number, number] => [w / 2 + lean * w * 0.75 * t ** 1.3, h * (1 - reach * t)];
      stem(Array.from({ length: 9 }, (_, i) => spot(i / 8)), 4, 'hsl(30 28% 22%)');
      for (let i = 1; i <= steps; i++) {
        const [x, y] = spot(i / steps);
        for (const side of [-1, 1]) leaf(x, y, -Math.PI / 2 + lean + side * between(0.7, 1.15), between(48, 74) * (1.15 - 0.4 * (i / steps)), between(14, 20), between(24, 38));
        if (i === steps) leaf(x, y, -Math.PI / 2 + lean, 56, 16, 37);
      }
    }
  });
  // Fallen twigs and dead leaves.
  inside('twig', (w, h) => {
    for (let i = 0; i < 7; i++) {
      const [x, y, turn, long] = [between(0.2, 0.8) * w, between(0.2, 0.8) * h, random() * 7, between(50, 110)];
      stem([[x, y], [x + Math.cos(turn) * long * 0.5, y + Math.sin(turn) * long * 0.5 + 6], [x + Math.cos(turn) * long, y + Math.sin(turn) * long]], between(3, 6), `hsl(${between(18, 30)} 30% ${between(16, 27)}%)`);
    }
  });
  return finished(source, false);
}

/** Needles, leaves and twigs lying on the ground, repeating at the edges. */
export function createLitterPicture(): CanvasTexture {
  const size = 512;
  const [source, pen] = canvas(size);
  const random = seededRandom(31);
  const between = (from: number, to: number): number => lerp(from, to, random());
  pen.fillStyle = 'hsl(18 34% 11%)';
  pen.fillRect(0, 0, size, size);
  pen.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const [x, y, turn] = [random() * size, random() * size, random() * Math.PI];
    const layer = i / 5200;
    const leafy = random() < 0.1;
    const long = leafy ? between(5, 9) : between(8, 26);
    pen.strokeStyle = pen.fillStyle = `hsl(${between(8, 27)} ${between(44, 66)}% ${lerp(11, 25, layer) * between(0.7, 1.35)}%)`;
    pen.lineWidth = between(1, 2.5);
    const [dx, dy] = [Math.cos(turn) * long, Math.sin(turn) * long];
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -30 || x + ox > size + 30 || y + oy < -30 || y + oy > size + 30) continue;
        pen.beginPath();
        if (leafy) pen.ellipse(x + ox, y + oy, long, long * 0.45, turn, 0, 7);
        else {
          pen.moveTo(x + ox, y + oy);
          pen.quadraticCurveTo(x + ox + dx * 0.5 + 2, y + oy + dy * 0.5 - 2, x + ox + dx, y + oy + dy);
        }
        if (leafy) pen.fill();
        else pen.stroke();
      }
    }
  }
  return finished(source, true);
}

export interface BarkPictures { colour: DataTexture; height: DataTexture }

/** Long, stringy ridges that split and join, with deep dark furrows between. */
export function createBarkPictures(): BarkPictures {
  const size = 512;
  const colour = new Uint8Array(size * size * 4);
  const height = new Uint8Array(size * size * 4);
  const random = seededRandom(5);
  const grid = Array.from({ length: 64 * 64 }, random);
  const value = (u: number, v: number, across: number, up: number, salt: number): number => {
    const [x, y] = [u * across, v * up];
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [MathUtils.smoothstep(x - ix, 0, 1), MathUtils.smoothstep(y - iy, 0, 1)];
    const at = (a: number, b: number): number => grid[((((a % across) + across) % across) * 31 + (((b % up) + up) % up) * 67 + salt * 419) & 4095] as number;
    return lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = y / size;
      const u = x / size + (value(x / size, v, 6, 5, 0) - 0.5) * 0.07;
      const ridge = 1 - Math.abs(value(u, v, 17, 3, 1) * 2 - 1);
      const strand = 1 - Math.abs(value(u, v, 38, 5, 2) * 2 - 1);
      const fibre = value(u, v, 118, 13, 3);
      const flake = value(u, v, 23, 26, 4);
      const furrow = MathUtils.smoothstep(ridge * 0.72 + strand * 0.28, 0.18, 0.62);
      const high = MathUtils.clamp(furrow * 0.74 + strand * 0.12 + fibre * 0.16 + (flake - 0.5) * 0.12, 0, 1);
      const patch = value(u, v, 5, 4, 5);
      const light = 0.2 + high * 0.8;
      const i = (y * size + x) * 4;
      // Red-brown, greyer where weathered.
      colour[i] = lerp(162, 136, patch) * light * lerp(0.75, 1.1, fibre);
      colour[i + 1] = lerp(89, 96, patch) * light * lerp(0.72, 1.08, fibre);
      colour[i + 2] = lerp(56, 71, patch) * light * lerp(0.7, 1.06, fibre);
      colour[i + 3] = 255;
      height.fill(high * 255, i, i + 4);
    }
  }
  const picture = (data: Uint8Array): DataTexture => {
    const texture = new DataTexture(data, size, size, RGBAFormat);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  };
  return { colour: Object.assign(picture(colour), { colorSpace: SRGBColorSpace }), height: picture(height) };
}
