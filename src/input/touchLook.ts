/** Camera intent gathered since the last read. Knows nothing about cameras. */
export interface LookIntent {
  /** Drag distance as a fraction of the screen height. */
  dragX: number;
  dragY: number;
  /** Pinch ratio: above 1 means fingers moved apart. */
  pinch: number;
}

interface Point {
  x: number;
  y: number;
}

export class TouchLook {
  private readonly pointers = new Map<number, Point>();
  private dragX = 0;
  private dragY = 0;
  private pinch = 1;

  constructor(private readonly element: HTMLElement) {
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerup', this.onEnd);
    element.addEventListener('pointercancel', this.onEnd);
    element.addEventListener('lostpointercapture', this.onEnd);
    element.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  /** Returns the accumulated intent and clears it. */
  consume(): LookIntent {
    const intent = { dragX: this.dragX, dragY: this.dragY, pinch: this.pinch };
    this.dragX = 0;
    this.dragY = 0;
    this.pinch = 1;
    return intent;
  }

  private readonly onDown = (event: PointerEvent): void => {
    this.element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  private readonly onMove = (event: PointerEvent): void => {
    const point = this.pointers.get(event.pointerId);
    if (!point) return;

    const spreadBefore = this.spread();
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    point.x = event.clientX;
    point.y = event.clientY;

    // Average over fingers, so a two-finger drag isn't twice as fast.
    const scale = 1 / (this.pointers.size * Math.max(this.element.clientHeight, 1));
    this.dragX += dx * scale;
    this.dragY += dy * scale;

    const spreadAfter = this.spread();
    if (spreadBefore > 0 && spreadAfter > 0) this.pinch *= spreadAfter / spreadBefore;
  };

  private readonly onEnd = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
  };

  /** Distance between the first two fingers, or 0 with fewer than two. */
  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
