import type { Scene } from 'three';
import type { Wildlife } from '../../wildlife/wildlife';
import { Herd } from './herd';
import * as shapes from './shapes';

/** Draws all the animals: one draw call for each kind, and shadows for the two that sit on the ground. */
export class Herds {
  private readonly herds: readonly Herd[];

  constructor(scene: Scene, { birds, squirrels, butterflies, dragonflies, soarers }: Wildlife) {
    this.herds = [
      new Herd(shapes.songbird(), birds, 'bird', true),
      new Herd(shapes.squirrel(), squirrels, 'squirrel', true),
      new Herd(shapes.butterfly(), butterflies, 'insect'),
      new Herd(shapes.dragonfly(), dragonflies, 'insect'),
      new Herd(shapes.soarer(), soarers, 'soarer'),
    ];
    scene.add(...this.herds.map(({ mesh }) => mesh));
  }

  update(): void {
    for (const herd of this.herds) herd.update();
  }
}
