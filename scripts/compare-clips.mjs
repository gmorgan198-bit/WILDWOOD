/**
 * Checks that every clip and mesh in one creature model is still in another, byte for byte.
 *
 *     node scripts/compare-clips.mjs approved.glb public/assets/creature.glb
 */
import fs from 'node:fs';

const read = (path) => {
  const raw = fs.readFileSync(path), length = raw.readUInt32LE(12);
  const doc = JSON.parse(raw.subarray(20, 20 + length)), data = raw.subarray(28 + length);
  const bytes = (i) => {
    const { bufferView, ...shape } = doc.accessors[i], { byteOffset = 0, byteLength } = doc.bufferViews[bufferView];
    return JSON.stringify(shape) + data.subarray(byteOffset, byteOffset + byteLength).toString('base64');
  };
  const clips = new Map(doc.animations.map(({ name, channels, samplers }) =>
    [name, JSON.stringify([channels, samplers.map((s) => [s.interpolation, bytes(s.input), bytes(s.output)])])]));
  const mesh = JSON.stringify([doc.nodes, doc.skins, doc.materials, doc.meshes.map((m) => m.primitives.map((p) => [bytes(p.indices), ...Object.values(p.attributes).map(bytes)]))]);
  return { clips, mesh };
};
const [before, after] = process.argv.slice(2).map(read);
const changed = [...before.clips].filter(([name, clip]) => after.clips.get(name) !== clip).map(([name]) => name);
console.log(`mesh ${before.mesh === after.mesh ? 'identical' : 'CHANGED'}, ${before.clips.size - changed.length} of ${before.clips.size} clips identical${changed.length ? `, CHANGED: ${changed}` : ''}`);
console.log(`new: ${[...after.clips.keys()].filter((name) => !before.clips.has(name)).join(', ') || 'none'}`);
process.exit(changed.length || before.mesh !== after.mesh ? 1 : 0);
