import { icons } from '../ui/icons';
import type { ButtonOffer, Command } from './controls';

/** One place for a button. What it does there can change; a press belongs to what it did when it landed. */
export class TouchButton {
  private offer: ButtonOffer | null = null;
  private pressed: Command | null = null;
  private held: Command | null = null;
  private readonly picture: SVGPathElement;
  private readonly caption: HTMLElement;

  constructor(private readonly element: HTMLButtonElement) {
    this.picture = element.querySelector('path') as SVGPathElement;
    this.caption = element.querySelector('span') as HTMLElement;
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointerup', this.onEnd);
    element.addEventListener('pointercancel', this.onEnd);
    element.addEventListener('lostpointercapture', this.onEnd);
    element.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  show(offer: ButtonOffer | null): void {
    const { element, offer: before } = this;
    if (offer === before) return;
    this.offer = offer;
    element.classList.toggle('away', !offer);
    element.setAttribute('aria-hidden', String(!offer));
    // Holding on through a change only counts if it still asks for the same thing. An
    // action never does: the press that caught a vine doesn't go on to climb it.
    if (!offer || offer.command !== this.held || (offer.command === 'action' && offer.label !== before?.label)) this.held = null;
    // A hidden button keeps its last face while it fades.
    if (!offer) return;
    this.caption.textContent = offer.label;
    this.picture.setAttribute('d', icons[offer.icon]);
    element.classList.toggle('on', offer.on === true);
    if (offer.on === undefined && offer.icon !== 'crouch') element.removeAttribute('aria-pressed');
    else element.setAttribute('aria-pressed', String(offer.on === true));
  }

  holds(command: Command): boolean {
    return this.held === command;
  }

  /** True once for each press. */
  takePress(command: Command): boolean {
    if (this.pressed !== command) return false;
    this.pressed = null;
    return true;
  }

  /** Fires on touch rather than release, and survives the thumb sliding off. */
  private readonly onDown = (event: PointerEvent): void => {
    event.preventDefault();
    if (!this.offer) return;
    this.element.setPointerCapture(event.pointerId);
    this.element.classList.add('pressed');
    this.pressed = this.held = this.offer.command;
  };

  private readonly onEnd = (): void => {
    this.element.classList.remove('pressed');
    this.held = null;
  };
}
