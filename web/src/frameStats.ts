export interface FrameSummary {
  readonly framesPerSecond: number;
  readonly worstFrameMs: number;
}

/** Summarizes frame times over fixed periods. The worst frame shows stutter an average hides. */
export class FrameStats {
  private totalMs = 0;
  private worstMs = 0;
  private frames = 0;

  constructor(private readonly periodMs: number) {}

  /** Returns a summary at the end of each period, otherwise null. */
  add(frameMs: number): FrameSummary | null {
    this.totalMs += frameMs;
    this.worstMs = Math.max(this.worstMs, frameMs);
    this.frames++;
    if (this.totalMs < this.periodMs) {
      return null;
    }
    const summary = { framesPerSecond: (this.frames * 1000) / this.totalMs, worstFrameMs: this.worstMs };
    this.totalMs = 0;
    this.worstMs = 0;
    this.frames = 0;
    return summary;
  }
}
