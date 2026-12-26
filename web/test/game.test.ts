import { describe, expect, it } from "vitest";

import { isCharacterShown, leanFor } from "../src/characterLayer";
import { encodeImageUpload } from "../src/connection";
import type { User } from "../src/gameState";
import { firstFreeColor } from "../src/ui/colorPicker";
import { findReturningUser } from "../src/ui/joinScreen";
import { dropIndex } from "../src/ui/turnOrderBar";

const radians = (degrees: number) => (degrees * Math.PI) / 180;

describe("characters", () => {
  it("stand upright at normal angles and lean back when seen from above", () => {
    expect(leanFor(radians(-10))).toBe(0);
    expect(leanFor(radians(60))).toBe(0);
    expect(leanFor(radians(75))).toBeCloseTo(radians(15));
    expect(leanFor(radians(90))).toBeCloseTo(radians(30));
  });

  it("are shown when their base is on or below the chosen level", () => {
    expect(isCharacterShown([0, 0, 5], 4)).toBe(true);
    expect(isCharacterShown([0, 0, 6], 4)).toBe(false);
  });
});

describe("encodeImageUpload", () => {
  it("matches the format in game_messages.hpp", () => {
    const message = encodeImageUpload(0x0201, new Uint8Array([9, 8]).buffer);
    expect([...new Uint8Array(message)]).toEqual([3, 0, 1, 2, 0, 0, 9, 8]);
  });
});

describe("joining", () => {
  const users: User[] = [
    { id: 1, name: "Morgan", role: "gameMaster", color: 0, connected: false },
    { id: 2, name: "Alice", role: "player", color: 1, connected: false },
    { id: 3, name: "Bob", role: "player", color: 3, connected: true },
  ];

  it("recognizes returning users", () => {
    expect(findReturningUser(users, " Alice ", "player")?.id).toBe(2);
    expect(findReturningUser(users, "Anyone", "gameMaster")?.id).toBe(1);
    expect(findReturningUser(users, "Bob", "player")).toBeUndefined();
    expect(findReturningUser(users, "Carol", "player")).toBeUndefined();
  });

  it("suggests a color nobody has", () => {
    expect(firstFreeColor(users)).toBe(2);
  });
});

describe("dropIndex", () => {
  it("finds the place between the other thumbnails", () => {
    expect([5, 15, 25, 99].map((x) => dropIndex([10, 20, 30], x))).toEqual([0, 1, 2, 3]);
  });
});
