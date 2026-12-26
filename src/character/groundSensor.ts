import { Vector3 } from 'three';
import { movementConfig } from '../data/movement';
import type { PhysicsWorld } from '../physics/physicsWorld';

const { groundProbeRadius: radius, groundProbeHeight: height } = movementConfig.body;
const DOWN = new Vector3(0, -1, 0);
const MIN_UP = Math.cos(movementConfig.slope.maxAngle);

export interface GroundReading {
  /** Height of the surface under the feet. */
  height: number;
  normal: Vector3;
  /** False when too steep to stand on. */
  walkable: boolean;
}

/** Finds the ground with a downward sphere cast, which rolls smoothly over edges. */
export class GroundSensor {
  private readonly centre = new Vector3();
  private readonly reading: GroundReading = { height: 0, normal: new Vector3(0, 1, 0), walkable: false };

  constructor(private readonly physics: PhysicsWorld) {}

  /** The result is reused by the next call. */
  read(feet: Vector3, reach: number): GroundReading | null {
    this.centre.set(feet.x, feet.y + height, feet.z);
    const travel = this.physics.castSphere(this.centre, DOWN, radius, height - radius + reach);
    if (travel === null) return null;
    this.centre.y -= travel;

    const { reading } = this;
    // A slightly larger sphere at the contact gives the surface direction.
    if (this.physics.overlap(this.centre, radius * 1.1, reading.normal) === 0) reading.normal.set(0, 1, 0);
    reading.walkable = reading.normal.y >= MIN_UP;
    reading.height = this.centre.y - radius / Math.max(reading.normal.y, MIN_UP);
    return reading;
  }
}
