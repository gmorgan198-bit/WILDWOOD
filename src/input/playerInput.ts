import type { Preferences } from '../core/preferences';
import type { MoveIntent } from '../character/characterMovement';
import { Joystick } from './joystick';
import { type LookIntent, TouchLook } from './touchLook';

export interface ControlElements {
  view: HTMLElement;
  stickZone: HTMLElement;
  stickBase: HTMLElement;
  stickKnob: HTMLElement;
  jump: HTMLButtonElement;
  sprint: HTMLButtonElement;
  action: HTMLButtonElement;
  crouch: HTMLButtonElement;
}

/** Turns touches into intent. Knows nothing about the character or camera. */
export class PlayerInput {
  private readonly stick: Joystick;
  private readonly look: TouchLook;
  private jumpHeld = false;
  private jumpPressed = false;
  private actionPressed = false;
  private actionHeld = false;
  private crouchPressed = false;
  private crouchHeld = false;
  private sprinting = false;

  constructor(private readonly elements: ControlElements, private readonly preferences: Preferences) {
    this.stick = new Joystick(elements.stickZone, elements.stickBase, elements.stickKnob, preferences);
    this.look = new TouchLook(elements.view);
    onPress(elements.jump, () => { this.jumpHeld = true; this.jumpPressed = true; }, () => { this.jumpHeld = false; });
    onPress(elements.sprint, () => this.setSprint(!this.sprinting));
    onPress(elements.action, () => { this.actionPressed = this.actionHeld = true; }, () => { this.actionHeld = false; });
    onPress(elements.crouch, () => { this.crouchPressed = this.crouchHeld = true; }, () => { this.crouchHeld = false; });
  }

  /** Intent for one physics step, relative to where the camera faces. */
  readMove(cameraYaw: number, actionPressed: boolean): MoveIntent {
    const { x, y } = this.stick;
    // Letting go of the stick ends a sprint, so it never sticks on by surprise.
    if (this.sprinting && !this.stick.active) this.setSprint(false);
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const intent: MoveIntent = {
      // The camera looks along (sin, cos); its right is (-cos, sin).
      x: sin * y - cos * x,
      z: cos * y + sin * x,
      sprint: this.sprinting,
      jumpHeld: this.jumpHeld,
      jumpPressed: this.jumpPressed,
      actionPressed,
      crouchPressed: this.crouchPressed,
      actionHeld: this.actionHeld,
      crouchHeld: this.crouchHeld,
      stickX: x,
      stickY: y,
      viewYaw: cameraYaw,
    };
    this.jumpPressed = this.crouchPressed = false;
    return intent;
  }

  readLook(): LookIntent {
    const intent = this.look.consume();
    const { lookSensitivity, invertLook } = this.preferences;
    intent.dragX *= lookSensitivity;
    intent.dragY *= lookSensitivity * (invertLook ? -1 : 1);
    return intent;
  }

  readAction(): boolean {
    const pressed = this.actionPressed;
    this.actionPressed = false;
    return pressed;
  }

  /** Shows the action button with a label, or hides it. */
  offerAction(label: string | null): void {
    const { action } = this.elements;
    if (action.hidden !== (label === null)) action.hidden = label === null;
    if (label === null || action.textContent === label) return;
    action.textContent = label;
    // A press that grabbed a vine doesn't go on to climb it.
    this.actionHeld = false;
  }

  /** What the jump button does now. */
  offerJump(label: string): void {
    const { jump } = this.elements;
    if (jump.textContent !== label) jump.textContent = label;
  }

  /** Shows the crouch button with a label, lit while crouched, or hides it. */
  offerCrouch(label: string | null, on: boolean): void {
    const { crouch } = this.elements;
    if (crouch.hidden !== (label === null)) crouch.hidden = label === null;
    if (label === null) this.crouchHeld = false;
    else if (crouch.textContent !== label) crouch.textContent = label;
    if (crouch.classList.contains('on') === on) return;
    crouch.classList.toggle('on', on);
    crouch.setAttribute('aria-pressed', String(on));
  }

  private setSprint(on: boolean): void {
    this.sprinting = on;
    this.elements.sprint.classList.toggle('on', on);
    this.elements.sprint.setAttribute('aria-pressed', String(on));
  }
}

/** Fires on touch rather than release, and survives the thumb sliding off. */
function onPress(button: HTMLButtonElement, press: () => void, release?: () => void): void {
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    button.classList.add('pressed');
    press();
  });
  const end = (): void => {
    button.classList.remove('pressed');
    release?.();
  };
  button.addEventListener('pointerup', end);
  button.addEventListener('pointercancel', end);
  button.addEventListener('lostpointercapture', end);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
}
