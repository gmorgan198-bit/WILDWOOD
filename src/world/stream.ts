import { worldConfig } from '../data/world';

const { piece: SIZE } = worldConfig;

/** One part of every square of the world, such as what is solid in it. */
export interface Layer {
  /** Made when the square is this near. Nothing is kept when below zero. */
  reach: number;
  /** Goes before others that are up to this many metres nearer. */
  readonly urgent: number;
  /** Makes it a little at a time. What it returns puts it away again. */
  build(ix: number, iz: number): Generator<void, () => void>;
}

interface Job { layer: Layer; ix: number; iz: number; due: number; work?: Generator<void, () => void> }

const name = (ix: number, iz: number): string => `${ix},${iz}`;

/** Metres from a place to a square, 0 inside it. */
export function awayFrom(ix: number, iz: number, x: number, z: number): number {
  return Math.hypot(Math.max(ix * SIZE - x, x - (ix + 1) * SIZE, 0), Math.max(iz * SIZE - z, z - (iz + 1) * SIZE, 0));
}

/** Makes the world round one place, a little in each frame, and puts away what is left behind. */
export class Stream {
  private readonly made = new Map<Layer, Map<string, { ix: number; iz: number; undo: () => void }>>();
  private queue: Job[] = [];
  private job: Job | null = null;
  private old: (() => void)[] = [];
  private planned: { x: number; z: number } | null = null;

  constructor(private readonly layers: readonly Layer[]) {
    for (const layer of layers) this.made.set(layer, new Map());
  }

  /** Whether everything near has been made. */
  get idle(): boolean {
    return !this.job && this.queue.length === 0;
  }

  /** How many squares of a layer there are. */
  count(layer: Layer): number {
    return this.made.get(layer)?.size ?? 0;
  }

  /** @param vx and `vz`, the speed of travel. What lies that way is made sooner, and what is behind later. */
  update(x: number, z: number, budget: number, vx = 0, vz = 0): void {
    this.plan(x, z, x + vx * worldConfig.ahead, z + vz * worldConfig.ahead);
    // Putting away is quick, but not all at once.
    this.old.pop()?.();
    if (this.idle) return;
    const until = performance.now() + budget;
    do this.advance(); while (!this.idle && performance.now() < until);
  }

  /** Makes everything near at once, before play. */
  finish(x: number, z: number): void {
    this.plan(x, z, x, z);
    while (!this.idle) this.advance();
  }

  /** Makes one layer at once, wherever it is missing this near. */
  ensure(layer: Layer, x: number, z: number, near: number): void {
    const made = this.made.get(layer);
    for (let iz = Math.floor((z - near) / SIZE); iz * SIZE <= z + near; iz++) {
      for (let ix = Math.floor((x - near) / SIZE); ix * SIZE <= x + near; ix++) {
        if (made?.has(name(ix, iz))) continue;
        const { job } = this;
        if (job && job.layer === layer && job.ix === ix && job.iz === iz) {
          while (this.job === job) this.advance();
          continue;
        }
        this.queue = this.queue.filter((other) => other.layer !== layer || other.ix !== ix || other.iz !== iz);
        this.run({ layer, ix, iz, due: 0 });
      }
    }
  }

  /** Looks again at what is wanted, after a layer's reach has changed. */
  again(): void {
    this.planned = null;
  }

  private run(job: Job): void {
    const work = job.layer.build(job.ix, job.iz);
    for (let next = work.next(); ; next = work.next()) if (next.done) return this.keep(job, next.value);
  }

  private keep({ layer, ix, iz }: Job, undo: () => void): void {
    this.made.get(layer)?.set(name(ix, iz), { ix, iz, undo });
  }

  private advance(): void {
    this.job ??= this.queue.pop() ?? null;
    const { job } = this;
    if (!job) return;
    job.work ??= job.layer.build(job.ix, job.iz);
    const next = job.work.next();
    if (!next.done) return;
    this.keep(job, next.value);
    this.job = null;
  }

  /** @param toX and `toZ`, where it will soon be. */
  private plan(x: number, z: number, toX: number, toZ: number): void {
    if (this.planned && Math.hypot(x - this.planned.x, z - this.planned.z) < 3) return;
    this.planned = { x, z };
    this.queue = [];
    const nearest = (ix: number, iz: number): number => Math.min(awayFrom(ix, iz, x, z), awayFrom(ix, iz, toX, toZ));
    for (const layer of this.layers) {
      const { reach, urgent } = layer;
      const made = this.made.get(layer) as Map<string, { ix: number; iz: number; undo: () => void }>;
      for (const [key, { ix, iz, undo }] of made) {
        if (reach >= 0 && nearest(ix, iz) <= reach + worldConfig.reach.keep) continue;
        made.delete(key);
        this.old.push(undo);
      }
      if (reach < 0) continue;
      for (let iz = Math.floor((Math.min(z, toZ) - reach) / SIZE); iz * SIZE <= Math.max(z, toZ) + reach; iz++) {
        for (let ix = Math.floor((Math.min(x, toX) - reach) / SIZE); ix * SIZE <= Math.max(x, toX) + reach; ix++) {
          const { job } = this;
          if (nearest(ix, iz) > reach || made.has(name(ix, iz)) || (job && job.layer === layer && job.ix === ix && job.iz === iz)) continue;
          this.queue.push({ layer, ix, iz, due: awayFrom(ix, iz, toX, toZ) - urgent });
        }
      }
    }
    // The next one is taken from the end.
    this.queue.sort((a, b) => b.due - a.due);
  }
}
