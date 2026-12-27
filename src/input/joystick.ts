import type { Preferences } from '../core/preferences';

const DEAD_ZONE = 0.12;
/** Thumb travel for full deflection, in CSS pixels, at sensitivity 1. */
const TRAVEL = 58;
/** Pushing this much further starts a run, and easing back to the second figure ends it. */
const RUN = [34, 14] as const;
/** Past the run ring by this much, the stick comes along, so turning back is always quick. */
const SLACK = 26;
/** This close to the side of the screen there is no more room, so a full push is a run. */
const EDGE = 14;

/** Floating stick: appears wherever the left thumb lands. */
export class Joystick {
  /** Right and up are positive, length 0..1. */
  x = 0;
  y = 0;
  /** Pushed past the outer ring. */
  running = false;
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

  private readonly onDown = (event: PointerEvent): void => {
    if (this.pointer !== null) return;
    this.pointer = event.pointerId;
    this.zone.setPointerCapture(event.pointerId);
    this.originX = event.clientX;
    this.originY = event.clientY;
    this.base.style.setProperty('--run', `${this.travel + RUN[0]}px`);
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
    this.setRunning(false);
    this.base.classList.remove('active');
  };

  private get travel(): number {
    return TRAVEL / this.preferences.stickSensitivity;
  }

  private setRunning(on: boolean): void {
    this.running = on;
    this.base.classList.toggle('running', on);
  }

  private apply(event: PointerEvent): void {
    const { travel } = this;
    let dx = event.clientX - this.originX;
    let dy = event.clientY - this.originY;
    let distance = Math.hypot(dx, dy);
    const furthest = travel + RUN[0] + SLACK;
    if (distance > furthest) {
      const pull = 1 - furthest / distance;
      this.originX += dx * pull;
      this.originY += dy * pull;
      dx -= dx * pull;
      dy -= dy * pull;
      distance = furthest;
    }
    this.base.style.transform = `translate(${this.originX}px, ${this.originY}px)`;
    const cramped = distance > travel && (event.clientX < EDGE || event.clientY > window.innerHeight - EDGE);
    this.setRunning(cramped || distance > travel + RUN[this.running ? 1 : 0]);
    const push = Math.min(distance / travel, 1);
    const amount = push < DEAD_ZONE ? 0 : (push - DEAD_ZONE) / (1 - DEAD_ZONE);
    this.x = distance > 0 ? (dx / distance) * amount : 0;
    this.y = distance > 0 ? (-dy / distance) * amount : 0;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}
