import { Matrix4, type Object3D, SkinnedMesh, Vector3 } from 'three';
import { Coat } from './coat';
import { Face } from './face';
import { trim } from './trim';

/**
 * Fur and a face, laid over the loaded model. It reads the skeleton and never writes to it, so it can't
 * change how anything moves. Make it before the materials are taught about water and the wood.
 */
export class CreatureLook {
  private readonly coat: Coat;
  private readonly face: Face;

  constructor(model: Object3D) {
    const [skin, eyes, horn] = ['Fur', 'Eyes', 'Horn'].map((name) => part(model, name)) as [SkinnedMesh, SkinnedMesh, SkinnedMesh];
    trim(skin);
    this.coat = new Coat(skin);
    skin.parent?.add(this.coat.mesh);
    const { bones, boneInverses } = skin.skeleton;
    const at = bones.findIndex(({ name }) => name === 'head');
    const rest = new Vector3().setFromMatrixPosition(new Matrix4().copy(boneInverses[at] as Matrix4).invert());
    this.face = new Face(eyes, horn, rest, (mesh) => bones[at]?.add(mesh));
  }

  /** @param layers of fur, or none for the painted coat alone. */
  setLayers(layers: number): void {
    this.coat.setLayers(layers);
  }

  /** @param distance from the eye to the creature. @param day 0 at night, 1 by day. */
  update(distance: number, speed: number, day: number, seconds: number): void {
    this.coat.update(distance, speed, seconds);
    this.face.update(day);
  }
}

function part(model: Object3D, name: string): SkinnedMesh {
  const found = model.getObjectByName(name);
  if (!(found instanceof SkinnedMesh)) throw new Error(`Creature model has no mesh "${name}"`);
  return found;
}
