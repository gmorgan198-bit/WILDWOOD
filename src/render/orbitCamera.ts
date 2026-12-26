import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { cameraSettings as settings } from '../data/settings';
import type { LookIntent } from '../input/touchLook';

/** Smoothed camera that orbits a fixed point. */
export class OrbitCamera {
  readonly camera = new PerspectiveCamera(settings.fovDegrees, 1, settings.near, settings.far);
  private readonly target = new Vector3(...settings.target);

  private yaw: number = settings.startYaw;
  private pitch: number = settings.startPitch;
  private distance: number = settings.startDistance;
  private goalYaw = this.yaw;
  private goalPitch = this.pitch;
  private goalDistance = this.distance;

  update(intent: LookIntent, seconds: number): void {
    this.goalYaw -= intent.dragX * settings.radiansPerScreenHeight;
    this.goalPitch = MathUtils.clamp(
      this.goalPitch + intent.dragY * settings.radiansPerScreenHeight,
      settings.minPitch,
      settings.maxPitch,
    );
    this.goalDistance = MathUtils.clamp(
      this.goalDistance / intent.pinch,
      settings.minDistance,
      settings.maxDistance,
    );

    this.yaw = MathUtils.damp(this.yaw, this.goalYaw, settings.damping, seconds);
    this.pitch = MathUtils.damp(this.pitch, this.goalPitch, settings.damping, seconds);
    this.distance = MathUtils.damp(this.distance, this.goalDistance, settings.damping, seconds);

    const flat = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * flat,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * flat,
    );
    this.camera.lookAt(this.target);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
