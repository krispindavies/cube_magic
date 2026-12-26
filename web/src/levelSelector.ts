/**
 * Tracks the highest level shown at full opacity. Showing a level takes the worker a moment, so
 * only one request is made at a time. If the level changes meanwhile, only the newest is requested.
 */
export class LevelSelector {
  private wanted: number;
  private isWaiting = false;
  private requested: number | null = null;

  constructor(
    private readonly levelCount: number,
    startingLevel: number,
    private readonly request: (level: number) => void,
  ) {
    this.wanted = startingLevel;
    this.requestIfNeeded();
  }

  /** Moves up or down, stopping at the top and bottom of the region. */
  move(levels: number): void {
    this.show(this.wanted + levels);
  }

  show(level: number): void {
    this.wanted = Math.min(Math.max(level, 0), this.levelCount - 1);
    this.requestIfNeeded();
  }

  /** Must be called once the requested level is on screen. */
  onShown(): void {
    this.isWaiting = false;
    this.requestIfNeeded();
  }

  private requestIfNeeded(): void {
    if (!this.isWaiting && this.wanted !== this.requested) {
      this.isWaiting = true;
      this.requested = this.wanted;
      this.request(this.wanted);
    }
  }
}

/** Returns how many levels a key press moves up (positive) or down, or 0 for other keys. */
export function levelChangeFor(code: string): number {
  switch (code) {
    case "KeyR":
    case "PageUp":
      return 1;
    case "KeyF":
    case "PageDown":
      return -1;
    default:
      return 0;
  }
}
