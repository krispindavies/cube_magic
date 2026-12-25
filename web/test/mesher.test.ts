import { describe, expect, it } from "vitest";

import { buildBlockMeshes, buildCutMeshes, FACE_OVERLAP, type MeshData } from "../src/mesher";
import { VoxelType, type RegionInfo, type Vector3Tuple } from "../src/protocol";
import { TextureLayer } from "../src/textureLayers";
import { VoxelVolume } from "../src/voxelVolume";

const EDGE = 4;

function makeVolume(size: Vector3Tuple, voxels: ReadonlyArray<readonly [Vector3Tuple, number]>): VoxelVolume {
  const counts = size.map((length) => Math.ceil(length / EDGE)) as [number, number, number];
  const info: RegionInfo = {
    kind: "regionInfo",
    chunkEdge: EDGE,
    size,
    startingLevel: 0,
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

const WHOLE = { startX: 0, startY: 0, endX: 4, endY: 4 };
const quadCount = (mesh: MeshData | null) => (mesh === null ? 0 : mesh.indices.length / 6);
const textureLayers = (mesh: MeshData | null) => new Set(mesh?.layers);

function axisRange(mesh: MeshData, axis: number): [number, number] {
  const values = [...mesh.positions].filter((_, i) => i % 3 === axis);
  // Undo the overlap, which is far smaller than half a foot.
  const rounded = values.map((value) => Math.round(value * 2) / 2 + 0); // Adding 0 turns -0 into 0.
  return [Math.min(...rounded), Math.max(...rounded)];
}

describe("buildBlockMeshes", () => {
  it("returns nothing for air", () => {
    expect(buildBlockMeshes(makeVolume([4, 4, 4], []), WHOLE)).toEqual({ solid: null, water: null });
  });

  it("draws the top and four sides of a lone voxel, sized in feet", () => {
    const { solid } = buildBlockMeshes(makeVolume([4, 4, 4], [[[1, 2, 1], VoxelType.STONE]]), WHOLE);
    expect(quadCount(solid)).toBe(5);
    expect(axisRange(solid!, 0)).toEqual([5, 10]);
    expect(axisRange(solid!, 1)).toEqual([10, 15]);
    expect(axisRange(solid!, 2)).toEqual([2.5, 5]);
  });

  it("winds every triangle to face along its normal", () => {
    const voxels = [[1, 1, 1], [2, 1, 1], [1, 2, 1]].map((position) => [position as [number, number, number], 1] as const);
    const { positions, normals, indices } = buildBlockMeshes(makeVolume([4, 4, 4], voxels), WHOLE).solid!;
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

  it("overlaps faces slightly to hide gaps", () => {
    const { solid } = buildBlockMeshes(makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.STONE]]), WHOLE);
    expect([...solid!.positions.slice(0, 2)]).toEqual([Math.fround(5 - FACE_OVERLAP), Math.fround(5 - FACE_OVERLAP)]);
  });

  it("merges flat areas, repeating the texture once per voxel", () => {
    const voxels = [1, 2].flatMap((y) => [0, 1, 2].map((x) => [[x, y, 0], VoxelType.STONE] as [Vector3Tuple, number]));
    const { solid } = buildBlockMeshes(makeVolume([4, 4, 4], voxels), WHOLE);
    expect(quadCount(solid)).toBe(5);
    expect(axisRange(solid!, 0)).toEqual([0, 15]);
    expect(axisRange(solid!, 1)).toEqual([5, 15]);
    // The top comes first: 3 voxels wide and 2 deep.
    expect([...solid!.uvs.slice(0, 8)]).toEqual([0, 0, 3, 0, 3, 2, 0, 2]);
  });

  it("does not merge different materials", () => {
    const volume = makeVolume([4, 4, 4], [[[0, 0, 0], VoxelType.STONE], [[1, 0, 0], VoxelType.DIRT]]);
    expect(quadCount(buildBlockMeshes(volume, WHOLE).solid)).toBe(8);
  });

  it("hides faces between touching voxels, including across blocks", () => {
    const volume = makeVolume([8, 4, 4], [[[3, 1, 1], VoxelType.STONE], [[4, 1, 1], VoxelType.DIRT]]);
    expect(quadCount(buildBlockMeshes(volume, WHOLE).solid)).toBe(4);
    expect(quadCount(buildBlockMeshes(volume, { startX: 4, startY: 0, endX: 8, endY: 4 }).solid)).toBe(4);
  });

  it("shows ground through water but not water against ground", () => {
    const volume = makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.DIRT], [[1, 1, 2], VoxelType.WATER]]);
    const { solid, water } = buildBlockMeshes(volume, WHOLE);
    expect(quadCount(solid)).toBe(5);
    expect(quadCount(water)).toBe(5);
  });

  it("records how much to draw for each level", () => {
    const volume = makeVolume([4, 4, 4], [[[1, 1, 1], VoxelType.STONE], [[1, 1, 2], VoxelType.STONE]]);
    // Four sides on each level, and a top on the higher one.
    expect([...buildBlockMeshes(volume, WHOLE).solid!.levelEnds]).toEqual([0, 4 * 6, 9 * 6, 9 * 6]);
  });
});

describe("buildCutMeshes", () => {
  const pillar = makeVolume(
    [4, 4, 4],
    [0, 1, 2, 3].map((z) => [[1, 1, z], VoxelType.BRICK] as [Vector3Tuple, number]),
  );

  it("caps what continues above the cut", () => {
    const { solidTops } = buildCutMeshes(pillar, 1, 2);
    expect(quadCount(solidTops)).toBe(1);
    expect(textureLayers(solidTops)).toEqual(new Set([TextureLayer.CUT]));
    expect(axisRange(solidTops!, 2)).toEqual([5, 5]);
  });

  it("builds the levels just above the cut, nearest first", () => {
    const { ghosts } = buildCutMeshes(pillar, 1, 2);
    expect(ghosts.map((ghost) => axisRange(ghost!, 2))).toEqual([[5, 7.5], [7.5, 10]]);
    // The nearer one has no top, because the pillar is solid from the cut upward.
    expect(ghosts.map(quadCount)).toEqual([4, 5]);
  });

  it("draws the tops of overhangs, but not of solid rock", () => {
    const overhang = makeVolume([4, 4, 4], [[[1, 1, 2], VoxelType.BRICK], [[1, 1, 3], VoxelType.BRICK]]);
    const [near, far] = buildCutMeshes(overhang, 1, 2).ghosts;
    expect(quadCount(near!)).toBe(5);
    expect(textureLayers(near!)).toEqual(new Set([TextureLayer.CUT, TextureLayer.BRICK]));
    expect(quadCount(far!)).toBe(5);
  });

  it("adds nothing at the top of the region", () => {
    expect(buildCutMeshes(pillar, 3, 2)).toEqual({ level: 3, solidTops: null, waterTops: null, ghosts: [null, null] });
  });

  it("keeps cut water separate from cut rock", () => {
    const volume = makeVolume([4, 4, 4], [[[1, 1, 0], VoxelType.WATER], [[1, 1, 1], VoxelType.WATER]]);
    const { solidTops, waterTops } = buildCutMeshes(volume, 0, 2);
    expect(solidTops).toBeNull();
    expect(quadCount(waterTops)).toBe(1);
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
