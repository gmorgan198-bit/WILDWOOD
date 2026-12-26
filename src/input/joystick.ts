import type { Preferences } from '../core/preferences';

const DEAD_ZONE = 0.12;
/** Thumb travel for full deflection, in CSS pixels, at sensitivity 1. */
const TRAVEL = 58;

/** Floating stick: appears wherever the left thumb lands. */
export class Joystick {
  /** Right and up are positive, length 0..1. */
  x = 0;
  y = 0;
  private pointer: number | null = null;
  private originX = 0;
  private originY = 0;

  constructor(
    private readonly zone: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
    private readonly preferences: Preferences,
  ) {
    zone.addEventListener('pointerdown', this.onDown);
    zone.addEventListener('pointermove', this.onMove);
    zone.addEventListener('pointerup', this.onEnd);
    zone.addEventListener('pointercancel', this.onEnd);
    zone.addEventListener('lostpointercapture', this.onEnd);
    zone.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  get active(): boolean {
    return this.pointer !== null;
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (this.pointer !== null) return;
    this.pointer = event.pointerId;
    this.zone.setPointerCapture(event.pointerId);
    this.originX = event.clientX;
    this.originY = event.clientY;
    this.base.style.transform = `translate(${this.originX}px, ${this.originY}px)`;
    this.base.classList.add('active');
    this.apply(event);
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerId === this.pointer) this.apply(event);
  };

  private readonly onEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) return;
    this.pointer = null;
    this.x = 0;
    this.y = 0;
    this.base.classList.remove('active');
  };

  private apply(event: PointerEvent): void {
    const dx = event.clientX - this.originX;
    const dy = event.clientY - this.originY;
    const distance = Math.hypot(dx, dy);
    const travel = TRAVEL / this.preferences.stickSensitivity;
    const push = Math.min(distance / travel, 1);
    const amount = push < DEAD_ZONE ? 0 : (push - DEAD_ZONE) / (1 - DEAD_ZONE);
    this.x = distance > 0 ? (dx / distance) * amount : 0;
    this.y = distance > 0 ? (-dy / distance) * amount : 0;
    const shown = distance > 0 ? Math.min(distance, TRAVEL) / distance : 0;
    this.knob.style.transform = `translate(${dx * shown}px, ${dy * shown}px)`;
  }
}
