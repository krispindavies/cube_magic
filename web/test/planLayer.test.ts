import { describe, expect, it } from "vitest";

import type { CharacterSize, KnownCharacter, QueuedAction } from "../src/gameState";
import { planSteps } from "../src/planLayer";

function makeCharacter(size: CharacterSize, queue: QueuedAction[]): KnownCharacter {
  return {
    id: 1,
    known: true,
    name: "Aria",
    owner: 1,
    size,
    image: null,
    position: [0, 0, 4],
    visible: true,
    canControl: true,
    canUndo: true,
    queue,
  };
}

describe("planSteps", () => {
  it("starts each action where earlier moves would leave the character", () => {
    const steps = planSteps(
      makeCharacter("medium", [
        { action: "move", target: [3, 4, 4] },
        { action: "attack", target: [3, 6, 4] },
      ]),
      [5, 5, 2.5],
    );
    expect(steps.map((step) => step.distanceFeet)).toEqual([25, 10]);
    expect(steps[1]!.from).toEqual(steps[0]!.to);
    expect(steps[0]!.from).toEqual([2.5, 2.5, 10]);
  });

  it("centers moves on large bases", () => {
    const [step] = planSteps(makeCharacter("large", [{ action: "move", target: [2, 0, 4] }]), [5, 5, 2.5]);
    expect([step!.from, step!.to]).toEqual([[5, 5, 10], [15, 5, 10]]);
  });

  it("measures a sphere from its center, wherever the caster is", () => {
    const [step] = planSteps(
      makeCharacter("medium", [{ action: "castSphere", target: [10, 10, 4], edge: [14, 10, 4] }]),
      [5, 5, 2.5],
    );
    expect(step!.from).toEqual([52.5, 52.5, 10]);
    expect(step!.distanceFeet).toBe(20);
  });
});
