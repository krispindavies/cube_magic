import { describe, expect, it } from "vitest";

import { buildBlockMeshes, type MeshData } from "../src/mesher";
import { VoxelType, type RegionInfo, type Vector3Tuple } from "../src/protocol";
import { VoxelVolume } from "../src/voxelVolume";

const EDGE = 4;

function makeVolume(size: Vector3Tuple, voxels: ReadonlyArray<readonly [Vector3Tuple, number]>): VoxelVolume {
  const counts = size.map((length) => Math.ceil(length / EDGE)) as [number, number, number];
  const info: RegionInfo = {
    kind: "regionInfo",
    chunkEdge: EDGE,
    size,
    voxelSize: [5, 5, 2.5],
    chunkCount: counts[0] * counts[1] * counts[2],
  };
  const volume = new VoxelVolume(info);
  for (let z = 0; z < counts[2]; z++) {
    for (let y = 0; y < counts[1]; y++) {
      for (let x = 0; x < counts[0]; x++) {
        const runs = new Uint16Array(EDGE ** 3 * 2);
        for (let i = 0; i < EDGE ** 3; i++) {
          runs[i * 2] = 1;
        }
        for (const [[voxelX, voxelY, voxelZ], type] of voxels) {
          const local = [voxelX - x * EDGE, voxelY - y * EDGE, voxelZ - z * EDGE] as const;
          if (local.every((value) => value >= 0 && value < EDGE)) {
            runs[(local[0] + EDGE * (local[1] + EDGE * local[2])) * 2 + 1] = type;
          }
        }
        volume.apply({ kind: "chunk", position: [x, y, z], runs });
      }
    }
  }
  return volume;
}

const faceCount = (mesh: MeshData | null) => (mesh === null ? 0 : mesh.indices.length / 6);

describe("buildBlockMeshes", () => {
  it("returns nothing for air", () => {
    expect(buildBlockMeshes(makeVolume([4, 4, 4], []), [0, 0, 0], [4, 4, 4])).toEqual({ solid: null, water: null });
  });

  it("draws six faces for a lone voxel, sized in feet", () => {
    const { solid } = buildBlockMeshes(makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.STONE]]), [0, 0, 0], [4, 4, 4]);
    expect(faceCount(solid)).toBe(6);
    const axis = (index: number) => [...solid!.positions].filter((_, i) => i % 3 === index);
    expect([Math.min(...axis(0)), Math.max(...axis(0))]).toEqual([5, 10]);
    expect([Math.min(...axis(2)), Math.max(...axis(2))]).toEqual([2.5, 5]);
  });

  it("winds every triangle to face along its normal", () => {
    const { solid } = buildBlockMeshes(makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.STONE]]), [0, 0, 0], [4, 4, 4]);
    const { positions, normals, indices } = solid!;
    const corner = (vertex: number) => [0, 1, 2].map((axis) => positions[vertex * 3 + axis]!);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [corner(indices[i]!), corner(indices[i + 1]!), corner(indices[i + 2]!)];
      const u = b!.map((value, axis) => value - a![axis]!);
      const v = c!.map((value, axis) => value - a![axis]!);
      const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const dot = cross.reduce((sum, value, axis) => sum + value * normals[indices[i]! * 3 + axis]!, 0);
      expect(dot).toBeGreaterThan(0);
    }
  });

  it("hides faces between touching voxels, including across blocks", () => {
    const volume = makeVolume([8, 4, 4], [[[3, 1, 1], VoxelType.STONE], [[4, 1, 1], VoxelType.DIRT]]);
    expect(faceCount(buildBlockMeshes(volume, [0, 0, 0], [4, 4, 4]).solid)).toBe(5);
    expect(faceCount(buildBlockMeshes(volume, [4, 0, 0], [8, 4, 4]).solid)).toBe(5);
  });

  it("shows ground through water but not water against ground", () => {
    const volume = makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.DIRT], [[1, 1, 2], VoxelType.WATER]]);
    const { solid, water } = buildBlockMeshes(volume, [0, 0, 0], [4, 4, 4]);
    expect(faceCount(solid)).toBe(6);
    expect(faceCount(water)).toBe(5);
  });

  it("skips the underside of the region", () => {
    const volume = makeVolume([4, 4, 4], [[[1, 1, 0], VoxelType.STONE]]);
    expect(faceCount(buildBlockMeshes(volume, [0, 0, 0], [4, 4, 4]).solid)).toBe(5);
  });
});

describe("VoxelVolume", () => {
  it("rejects chunks with the wrong number of voxels", () => {
    const volume = makeVolume([4, 4, 4], []);
    const chunk = (length: number) =>
      ({ kind: "chunk", position: [0, 0, 0], runs: new Uint16Array([length, 0]) }) as const;
    expect(() => volume.apply(chunk(63))).toThrow("too few");
    expect(() => volume.apply(chunk(65))).toThrow("too many");
  });
});
