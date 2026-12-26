/** How the view is drawn. Lower quality costs less per pixel. */
export interface QualityLevel {
  /** Smooths jagged edges by taking several samples per pixel. */
  readonly smoothEdges: boolean;
  /** Fraction of the full drawing resolution along each axis. */
  readonly resolutionScale: number;
}

export type QualityMode = "auto" | "high";

export const HIGHEST_QUALITY: QualityLevel = { smoothEdges: true, resolutionScale: 1 };

const LEVELS: readonly QualityLevel[] = [
  HIGHEST_QUALITY,
  { smoothEdges: false, resolutionScale: 1 },
  { smoothEdges: false, resolutionScale: 0.85 },
  { smoothEdges: false, resolutionScale: 0.7 },
];

/** Below the 60 fps target, with room for the odd missed frame. */
const MIN_FRAMES_PER_SECOND = 54;
/** A step down must raise the frame rate by at least this factor to be worth its lower quality. */
const MIN_IMPROVEMENT = 1.1;
const MEASURE_MS = 1500;
/** Skipped after each change, because changing quality causes slow frames of its own. */
const SETTLE_MS = 500;
/** Longer gaps mean the page was hidden or the computer slept, not that drawing is slow. */
const MAX_FRAME_MS = 500;

const STORAGE_KEY = "cubeMagic.quality";

export function loadQualityMode(storage: Pick<Storage, "getItem">): QualityMode {
  return storage.getItem(STORAGE_KEY) === "high" ? "high" : "auto";
}

export function saveQualityMode(storage: Pick<Storage, "setItem">, mode: QualityMode): void {
  storage.setItem(STORAGE_KEY, mode);
}

/**
 * Lowers quality one level at a time while the frame rate is too low, and undoes the last step if
 * lowering the resolution did not help enough. Otherwise it never raises quality by itself: screens cap the frame rate,
 * so there is no telling whether a higher level would keep up.
 */
export class AutoQuality {
  private index = 0;
  /** Frame rate measured just before the last step down. */
  private previousRate: number | null = null;
  private isSettled = false;
  private settleMs = SETTLE_MS;
  private totalMs = 0;
  private frames = 0;

  get level(): QualityLevel {
    return LEVELS[this.index]!;
  }

  /** Starts again from the highest quality, for example after the window changes size. */
  reset(): void {
    this.index = 0;
    this.previousRate = null;
    this.isSettled = false;
    this.startMeasuring();
  }

  /** Records a frame. Returns true if the level changed. */
  addFrame(frameMs: number): boolean {
    if (this.isSettled) {
      return false;
    }
    if (frameMs > MAX_FRAME_MS) {
      this.startMeasuring();
      return false;
    }
    if (this.settleMs > 0) {
      this.settleMs -= frameMs;
      return false;
    }
    this.totalMs += frameMs;
    this.frames++;
    if (this.totalMs < MEASURE_MS) {
      return false;
    }
    const framesPerSecond = (this.frames * 1000) / this.totalMs;
    this.totalMs = 0;
    this.frames = 0;
    if (framesPerSecond < MIN_FRAMES_PER_SECOND && this.previousRate !== null) {
      // Leave edge smoothing off regardless. It is costly, and its benefit can be masked while
      // another window is using the GPU.
      const isResolutionStep = LEVELS[this.index - 1]!.resolutionScale !== this.level.resolutionScale;
      if (isResolutionStep && framesPerSecond < this.previousRate * MIN_IMPROVEMENT) {
        this.index--;
        this.isSettled = true;
        return true;
      }
    }
    // The last step helped, so later slowdowns are judged afresh.
    this.previousRate = null;
    if (framesPerSecond >= MIN_FRAMES_PER_SECOND || this.index === LEVELS.length - 1) {
      return false;
    }
    this.previousRate = framesPerSecond;
    this.index++;
    this.startMeasuring();
    return true;
  }

  private startMeasuring(): void {
    this.settleMs = SETTLE_MS;
    this.totalMs = 0;
    this.frames = 0;
  }
}
