import { describe, expect, it } from "vitest";

import { VoxelType, type Vector3Tuple } from "../src/protocol";
import { pickTile, VoxelGrid } from "../src/tilePicking";

/** An 8 x 8 x 8 region with a floor one voxel thick, plus extra solid voxels. */
function makeGrid(...solid: Vector3Tuple[]): VoxelGrid {
  const types = new Uint8Array(8 ** 3);
  types.fill(VoxelType.STONE, 0, 64);
  for (const [x, y, z] of solid) {
    types[x + 8 * (y + 8 * z)] = VoxelType.STONE;
  }
  return new VoxelGrid([8, 8, 8], types);
}

describe("pickTile", () => {
  it("finds the floor straight below", () => {
    expect(pickTile(makeGrid(), [2.5, 3.5, 20], [0, 0, -1], 7)).toEqual({ tile: [2, 3, 1], distance: 19 });
  });

  it("follows slanted rays in every direction", () => {
    expect(pickTile(makeGrid(), [-4.5, 3.5, 6], [1, 0, -0.5], 7)?.tile).toEqual([5, 3, 1]);
    expect(pickTile(makeGrid(), [12.5, 3.5, 6], [-1, 0, -0.5], 7)?.tile).toEqual([2, 3, 1]);
    expect(pickTile(makeGrid(), [3.5, 12.5, 6], [0, -1, -0.5], 7)?.tile).toEqual([3, 2, 1]);
  });

  it("finds the top of a ledge from its side", () => {
    const grid = makeGrid([4, 3, 1], [4, 3, 2]);
    expect(pickTile(grid, [0.5, 3.5, 2.2], [1, 0, -0.2], 7)?.tile).toEqual([4, 3, 3]);
  });

  it("ignores everything above the chosen level", () => {
    const grid = makeGrid([2, 3, 5]);
    expect(pickTile(grid, [2.5, 3.5, 20], [0, 0, -1], 7)?.tile).toEqual([2, 3, 6]);
    expect(pickTile(grid, [2.5, 3.5, 20], [0, 0, -1], 3)?.tile).toEqual([2, 3, 1]);
  });

  it("finds nothing on rock that continues above the cut, or outside the region", () => {
    const grid = makeGrid([2, 3, 1], [2, 3, 2], [2, 3, 3]);
    expect(pickTile(grid, [2.5, 3.5, 20], [0, 0, -1], 2)).toBeNull();
    expect(pickTile(grid, [2.5, 3.5, 20], [0, 0, 1], 7)).toBeNull();
    expect(pickTile(grid, [9.5, 3.5, 20], [0, 0, -1], 7)).toBeNull();
  });
});
