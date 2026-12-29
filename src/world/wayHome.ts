import { MathUtils } from 'three';
import { homeConfig as config } from '../data/home';

/** Decides when the lights that lead home are there. They come to a creature at rest, and leave one that goes another way. */
export class WayHome {
  /** 0 when they are gone, 1 when they are there. */
  shown = 0;
  private called = false;
  private resting = 0;
  private astray = 0;

  /** @param on whether the player wants them. */
  update(x: number, z: number, vx: number, vz: number, seconds: number, on: boolean): void {
    const [far, speed] = [Math.hypot(x, z), Math.hypot(vx, vz)];
    const moving = speed > 0.3;
    this.resting = moving ? 0 : this.resting + seconds;
    if (!on || far < config.near) this.called = false;
    else if (!this.called && far > config.far && this.resting > config.rest) {
      this.called = true;
      this.astray = 0;
    }
    if (this.called && moving) {
      const homeward = -(vx * x + vz * z) / (speed * far);
      this.astray = homeward > 0.2 ? 0 : this.astray + seconds;
      if (this.astray > config.patience) this.called = false;
    }
    this.shown = MathUtils.damp(this.shown, this.called ? 1 : 0, config.rate, seconds);
    if (this.shown < 0.004 && !this.called) this.shown = 0;
  }
}
