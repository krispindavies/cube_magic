import { describe, expect, it } from "vitest";

import { FrameStats } from "../src/frameStats";
import { panOffset, readKeyboard } from "../src/keyboardCamera";

describe("keyboard camera", () => {
  it("cancels opposite keys", () => {
    expect(readKeyboard(new Set(["KeyW", "KeyS", "KeyD"]))).toEqual({ forward: 0, right: 1, turn: 0 });
  });

  it("pans relative to the view", () => {
    const [x, y] = panOffset({ forward: 0, right: 1, turn: 0 }, 0, 10, 100, 1);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeCloseTo(0);
  });

  it("does not pan faster diagonally", () => {
    const straight = panOffset({ forward: 1, right: 0, turn: 0 }, 3, 4, 100, 1);
    const diagonal = panOffset({ forward: 1, right: 1, turn: 0 }, 3, 4, 100, 1);
    expect(Math.hypot(...diagonal)).toBeCloseTo(Math.hypot(...straight));
  });
});

describe("FrameStats", () => {
  it("reports the average rate and worst frame each period", () => {
    const stats = new FrameStats(100);
    expect(stats.add(10)).toBeNull();
    expect(stats.add(50)).toBeNull();
    expect(stats.add(40)).toEqual({ framesPerSecond: 30, worstFrameMs: 50 });
    expect(stats.add(10)).toBeNull();
  });
});
