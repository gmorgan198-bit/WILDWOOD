import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { CharacterView } from '../character/character';
import type { Preferences } from '../core/preferences';
import { cameraSettings as settings } from '../data/settings';
import { underConfig } from '../data/under';
import type { LookIntent } from '../input/touchLook';
import type { PhysicsWorld } from '../physics/physicsWorld';

/** Third-person camera. Turning is immediate; only position lags, and slightly. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(settings.fovDegrees, 1, settings.near, settings.far);
  /** Direction the camera faces on the ground, as the character's yaw. */
  yaw = 0;
  private pitch: number = settings.startPitch;
  private distance: number;
  private sinceTouched = 10;
  private readonly focus = new Vector3();
  private readonly backwards = new Vector3();
  private started = false;
  /** 0..1 how far it has gone down to look at something hanging under a branch. */
  private below = 0;

  constructor(private readonly physics: PhysicsWorld, private readonly preferences: Preferences) {
    this.distance = preferences.cameraDistance;
  }

  update(look: LookIntent, subject: CharacterView, seconds: number): void {
    this.below = MathUtils.damp(this.below, subject.climb.below, underConfig.camera.rate, seconds);
    if (this.below < 0.001) this.below = 0;
    this.turn(look, subject, seconds);
    this.follow(subject, seconds);
    this.place(look, subject, seconds);
  }

  /** Looks this way at once, from behind wherever the character is next. */
  face(yaw: number): void {
    this.yaw = yaw;
    this.started = false;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private turn(look: LookIntent, subject: CharacterView, seconds: number): void {
    this.yaw -= look.dragX * settings.radiansPerScreenHeight;
    this.pitch = MathUtils.clamp(
      this.pitch + look.dragY * settings.radiansPerScreenHeight, settings.minPitch, settings.maxPitch);
    this.sinceTouched = look.dragX || look.dragY ? 0 : this.sinceTouched + seconds;

    if (!this.preferences.autoFollow || this.sinceTouched < settings.followDelay) return;
    if (subject.climb.comingRound) {
      const off = Math.atan2(Math.sin(subject.yaw - this.yaw), Math.cos(subject.yaw - this.yaw));
      this.yaw += MathUtils.clamp(off * 2, -1, 1) * underConfig.camera.comeRound * seconds;
      return;
    }
    const climbing = subject.climb.phase !== 'off';
    if (subject.speed < (climbing ? 0.1 : 0.5)) return;
    // Drifts behind the character. sin() means running at the camera leaves it alone.
    const behind = Math.sin(subject.yaw - this.yaw);
    const eagerness = (climbing ? 0.7 : Math.min(subject.speed / 4, 1)) * Math.min((this.sinceTouched - settings.followDelay) * 1.5, 1);
    this.yaw += behind * settings.followRate * eagerness * seconds;
  }

  private follow(subject: CharacterView, seconds: number): void {
    const { x, y, z } = subject.position;
    const height = y + settings.focusHeight - this.below * underConfig.camera.lower;
    if (!this.started) {
      this.focus.set(x, height, z);
      this.started = true;
    }
    const keepUp = Math.max(settings.followDamping, subject.speed / settings.mostBehind);
    this.focus.x = MathUtils.damp(this.focus.x, x, keepUp, seconds);
    this.focus.z = MathUtils.damp(this.focus.z, z, keepUp, seconds);
    // Height is softer, so steps and landings don't shake the view.
    this.focus.y = MathUtils.damp(this.focus.y, height, settings.heightDamping, seconds);
    this.focus.y = MathUtils.clamp(this.focus.y, height - 0.9, height + 0.9);
  }

  private place(look: LookIntent, subject: CharacterView, seconds: number): void {
    const { preferences, camera } = this;
    preferences.cameraDistance = MathUtils.clamp(
      preferences.cameraDistance / look.pinch, settings.minDistance, settings.maxDistance);

    const pitch = this.pitch - this.below * underConfig.camera.pitch;
    const flat = Math.cos(pitch);
    this.backwards.set(-Math.sin(this.yaw) * flat, Math.sin(pitch), -Math.cos(this.yaw) * flat);
    const wanted = preferences.cameraDistance;
    const clear = this.physics.castSphere(this.focus, this.backwards, settings.collisionRadius, wanted) ?? wanted;
    // Jumps in at once so nothing blocks the view, then eases back out.
    if (clear < this.distance) this.distance = Math.max(clear, 0.25);
    else this.distance = MathUtils.damp(this.distance, clear, settings.returnDamping, seconds);

    camera.position.copy(this.focus).addScaledVector(this.backwards, this.distance);
    camera.lookAt(this.focus);

    const rush = MathUtils.smoothstep(subject.speed, 3, 6);
    const charge = MathUtils.smoothstep(subject.speed, 5.5, 8.6);
    const bolt = MathUtils.smoothstep(subject.speed, 9, 16);
    const fov = MathUtils.damp(camera.fov, settings.fovDegrees + rush * settings.sprintFov + charge * settings.chargeFov + bolt * settings.boltFov, 4, seconds);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
