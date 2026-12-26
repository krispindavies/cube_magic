import { describe, expect, it } from "vitest";

import { AutoQuality, HIGHEST_QUALITY, loadQualityMode, saveQualityMode, type QualityLevel } from "../src/quality";

function runFrames(quality: AutoQuality, frameMs: number, totalMs: number): number {
  let changes = 0;
  for (let elapsed = 0; elapsed < totalMs; elapsed += frameMs) {
    changes += quality.addFrame(frameMs) ? 1 : 0;
  }
  return changes;
}

/** Draws frames whose duration depends on the current level. */
function drawFor(quality: AutoQuality, totalMs: number, frameMsAt: (level: QualityLevel) => number): void {
  for (let elapsed = 0; elapsed < totalMs; elapsed += frameMsAt(quality.level)) {
    quality.addFrame(frameMsAt(quality.level));
  }
}

describe("AutoQuality", () => {
  it("keeps the highest quality at 60 fps", () => {
    const quality = new AutoQuality();
    expect(runFrames(quality, 1000 / 60, 20_000)).toBe(0);
    expect(quality.level).toEqual(HIGHEST_QUALITY);
  });

  it("turns off edge smoothing before lowering resolution", () => {
    const quality = new AutoQuality();
    while (!quality.addFrame(40)) {
      // Keep drawing slow frames until the level changes.
    }
    expect(quality.level).toEqual({ smoothEdges: false, resolutionScale: 1 });
  });

  it("lowers resolution to the lowest level while each step helps", () => {
    const quality = new AutoQuality();
    drawFor(quality, 60_000, ({ smoothEdges, resolutionScale }) => (smoothEdges ? 80 : 50 * resolutionScale ** 2));
    expect(quality.level).toEqual({ smoothEdges: false, resolutionScale: 0.7 });
  });

  it("goes back to full resolution if lowering it does not help", () => {
    const quality = new AutoQuality();
    drawFor(quality, 60_000, ({ smoothEdges }) => (smoothEdges ? 40 : 21));
    expect(quality.level).toEqual({ smoothEdges: false, resolutionScale: 1 });
  });

  it("leaves edge smoothing off when nothing helps", () => {
    const quality = new AutoQuality();
    drawFor(quality, 60_000, () => 40);
    expect(quality.level).toEqual({ smoothEdges: false, resolutionScale: 1 });
  });

  it("ignores gaps while the page is hidden", () => {
    const quality = new AutoQuality();
    for (let i = 0; i < 20; i++) {
      runFrames(quality, 1000 / 60, 1000);
      expect(quality.addFrame(30_000)).toBe(false);
    }
    expect(quality.level).toEqual(HIGHEST_QUALITY);
  });

  it("returns to the highest quality when reset", () => {
    const quality = new AutoQuality();
    drawFor(quality, 10_000, ({ smoothEdges }) => (smoothEdges ? 40 : 21));
    expect(quality.level).not.toEqual(HIGHEST_QUALITY);
    quality.reset();
    expect(quality.level).toEqual(HIGHEST_QUALITY);
  });
});

describe("saved quality mode", () => {
  it("defaults to automatic and remembers the choice", () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    };
    expect(loadQualityMode(storage)).toBe("auto");
    saveQualityMode(storage, "high");
    expect(loadQualityMode(storage)).toBe("high");
  });
});
