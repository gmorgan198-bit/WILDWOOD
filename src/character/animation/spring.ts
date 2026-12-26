/** Damped spring, stepped finely enough to stay stable at low frame rates. */
export class Spring {
  value = 0;
  velocity = 0;

  constructor(private readonly stiffness: number, private readonly damping: number) {}

  update(target: number, seconds: number): number {
    const steps = Math.max(1, Math.ceil(seconds * 120));
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * dt;
      this.value += this.velocity * dt;
    }
    return this.value;
  }
}
