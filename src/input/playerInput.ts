import type { Preferences } from '../core/preferences';
import type { MoveIntent } from '../character/characterMovement';
import type { Command, Controls } from './controls';
import { Joystick } from './joystick';
import { TouchButton } from './touchButton';
import { type LookIntent, TouchLook } from './touchLook';

export interface ControlElements {
  view: HTMLElement;
  stickZone: HTMLElement;
  stickBase: HTMLElement;
  stickKnob: HTMLElement;
  main: HTMLButtonElement;
  low: HTMLButtonElement;
  top: HTMLButtonElement;
}

/** Turns touches into intent. Knows nothing about the character or camera. */
export class PlayerInput {
  private readonly stick: Joystick;
  private readonly look: TouchLook;
  private readonly main: TouchButton;
  private readonly low: TouchButton;
  private readonly top: TouchButton;
  private readonly buttons: readonly TouchButton[];

  constructor(elements: ControlElements, private readonly preferences: Preferences) {
    this.stick = new Joystick(elements.stickZone, elements.stickBase, elements.stickKnob, preferences);
    this.look = new TouchLook(elements.view);
    this.main = new TouchButton(elements.main);
    this.low = new TouchButton(elements.low);
    this.top = new TouchButton(elements.top);
    this.buttons = [this.main, this.low, this.top];
  }

  /** Intent for one physics step, relative to where the camera faces. */
  readMove(cameraYaw: number, actionPressed: boolean): MoveIntent {
    const { x, y, running } = this.stick;
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    return {
      // The camera looks along (sin, cos); its right is (-cos, sin).
      x: sin * y - cos * x,
      z: cos * y + sin * x,
      sprint: running,
      jumpHeld: this.holds('jump'),
      jumpPressed: this.takePress('jump'),
      foldPressed: this.takePress('fold'),
      actionPressed,
      crouchPressed: this.takePress('crouch'),
      actionHeld: this.holds('action'),
      crouchHeld: this.holds('crouch'),
      stickX: x,
      stickY: y,
      viewYaw: cameraYaw,
    };
  }

  readLook(): LookIntent {
    const intent = this.look.consume();
    const { lookSensitivity, invertLook } = this.preferences;
    intent.dragX *= lookSensitivity;
    intent.dragY *= lookSensitivity * (invertLook ? -1 : 1);
    return intent;
  }

  readAction(): boolean {
    return this.takePress('action');
  }

  /** Shows what each button does now. */
  show(controls: Controls): void {
    this.main.show(controls.main);
    this.low.show(controls.low);
    this.top.show(controls.top);
  }

  private holds(command: Command): boolean {
    return this.buttons.some((button) => button.holds(command));
  }

  private takePress(command: Command): boolean {
    let any = false;
    for (const button of this.buttons) any = button.takePress(command) || any;
    return any;
  }
}
