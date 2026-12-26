import { VoxelType, type Vector3Tuple } from "./protocol";

/** The region's voxels, for finding what is under the mouse pointer. */
export class VoxelGrid {
  constructor(
    readonly size: Vector3Tuple,
    /** One byte per voxel, ordered by x, then y, then z. */
    private readonly types: Uint8Array,
  ) {}

  /** Positions outside the region count as air. */
  isOpen(x: number, y: number, z: number): boolean {
    const [sizeX, sizeY, sizeZ] = this.size;
    if (x < 0 || y < 0 || z < 0 || x >= sizeX || y >= sizeY || z >= sizeZ) {
      return true;
    }
    return this.types[x + sizeX * (y + sizeY * z)] === VoxelType.AIR;
  }

  /** Whether nothing between a position and the top of a level hides it from above. */
  isOpenUpTo(position: Vector3Tuple, level: number): boolean {
    for (let z = position[2]; z <= level; z++) {
      if (!this.isOpen(position[0], position[1], z)) {
        return false;
      }
    }
    return true;
  }
}

export interface TileHit {
  /** The open voxel above the ground, which is where a character would stand. */
  readonly tile: Vector3Tuple;
  /** Distance along the ray, in multiples of its direction. */
  readonly distance: number;
}

/**
 * Finds the ground a ray points at, ignoring everything above the chosen level. The ray is in
 * voxels. Pointing at the side of a ledge finds the ground on top of it.
 */
export function pickTile(
  grid: VoxelGrid,
  origin: Vector3Tuple,
  direction: Vector3Tuple,
  level: number,
): TileHit | null {
  const end = [grid.size[0], grid.size[1], level + 1] as const;
  // Find where the ray enters the visible part of the region.
  let entry = 0;
  let exit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (direction[axis] === 0) {
      if (origin[axis]! < 0 || origin[axis]! > end[axis]!) {
        return null;
      }
      continue;
    }
    const first = -origin[axis]! / direction[axis]!;
    const second = (end[axis]! - origin[axis]!) / direction[axis]!;
    entry = Math.max(entry, Math.min(first, second));
    exit = Math.min(exit, Math.max(first, second));
  }
  if (entry >= exit) {
    return null;
  }

  // Step from voxel to voxel along the ray.
  const voxel = [0, 0, 0];
  const step = [0, 0, 0];
  const nextCrossing = [Infinity, Infinity, Infinity];
  const crossingInterval = [Infinity, Infinity, Infinity];
  for (let axis = 0; axis < 3; axis++) {
    const start = origin[axis]! + direction[axis]! * entry;
    voxel[axis] = Math.min(Math.max(Math.floor(start), 0), end[axis]! - 1);
    if (direction[axis] !== 0) {
      step[axis] = Math.sign(direction[axis]!);
      const boundary = voxel[axis]! + (step[axis]! > 0 ? 1 : 0);
      nextCrossing[axis] = (boundary - origin[axis]!) / direction[axis]!;
      crossingInterval[axis] = Math.abs(1 / direction[axis]!);
    }
  }
  let distance = entry;
  while (voxel.every((value, axis) => value >= 0 && value < end[axis]!)) {
    const [x, y] = voxel as [number, number, number];
    let z = voxel[2]!;
    if (!grid.isOpen(x, y, z)) {
      while (z <= level && !grid.isOpen(x, y, z)) {
        z++;
      }
      // Sliced rock has no ground to stand on, unless the cut is exactly at its top.
      return grid.isOpen(x, y, z) && z < grid.size[2] ? { tile: [x, y, z], distance } : null;
    }
    const axis = nextCrossing.indexOf(Math.min(...nextCrossing));
    distance = nextCrossing[axis]!;
    voxel[axis]! += step[axis]!;
    nextCrossing[axis]! += crossingInterval[axis]!;
  }
  return null;
}
