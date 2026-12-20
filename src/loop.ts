export interface LoopCallbacks {
  update: (fixedDt: number) => void;
  render: (alpha: number) => void;
}

export class FixedLoop {
  private readonly fixedDt = 1 / 60;
  private readonly maxFrameDt = 0.1;
  private accumulator = 0;
  private lastTime = 0;
  private rafId: number | null = null;
  private running = false;

  constructor(private readonly callbacks: LoopCallbacks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now() * 0.001;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number): void => {
    if (!this.running) return;

    const now = nowMs * 0.001;
    const rawDt = now - this.lastTime;
    this.lastTime = now;
    const frameDt = Math.min(Math.max(rawDt, 0), this.maxFrameDt);

    this.accumulator += frameDt;
    while (this.accumulator >= this.fixedDt) {
      this.callbacks.update(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.callbacks.render(alpha);
    this.rafId = requestAnimationFrame(this.tick);
  };
}
