import { describe, expect, it } from "vitest";

import { levelChangeFor, LevelSelector } from "../src/levelSelector";

function makeSelector(levelCount: number, startingLevel: number) {
  const requests: number[] = [];
  return { requests, selector: new LevelSelector(levelCount, startingLevel, (level) => requests.push(level)) };
}

describe("LevelSelector", () => {
  it("requests the starting level", () => {
    expect(makeSelector(60, 33).requests).toEqual([33]);
  });

  it("skips to the newest level after a slow one", () => {
    const { requests, selector } = makeSelector(60, 33);
    selector.move(1);
    selector.move(1);
    selector.move(1);
    expect(requests).toEqual([33]);
    selector.onShown();
    expect(requests).toEqual([33, 36]);
  });

  it("stops at the top and bottom", () => {
    const { requests, selector } = makeSelector(3, 1);
    selector.onShown();
    selector.move(5);
    selector.onShown();
    selector.move(1);
    selector.move(-9);
    expect(requests).toEqual([1, 2, 0]);
  });
});

describe("levelChangeFor", () => {
  it("maps both pairs of keys", () => {
    expect(["KeyR", "PageUp", "KeyF", "PageDown", "KeyW"].map(levelChangeFor)).toEqual([1, 1, -1, -1, 0]);
  });
});
