import { VoxelType, type Chunk, type RegionInfo, type Vector3Tuple } from "./protocol";

/** Returned for positions outside the region. */
export const OUTSIDE = -1;

/** The client's copy of a region's voxels, filled in chunk by chunk. */
export class VoxelVolume {
  readonly chunkCounts: Vector3Tuple;
  private readonly voxels: Uint16Array;
  private readonly received = new Set<number>();

  constructor(readonly info: RegionInfo) {
    const count = (length: number) => Math.ceil(length / info.chunkEdge);
    this.chunkCounts = [count(info.size[0]), count(info.size[1]), count(info.size[2])];
    const total = this.chunkCounts[0] * this.chunkCounts[1] * this.chunkCounts[2];
    if (!(total > 0) || total !== info.chunkCount) {
      throw new Error("Region info has an inconsistent chunk count");
    }
    this.voxels = new Uint16Array(info.size[0] * info.size[1] * info.size[2]);
  }

  get receivedCount(): number {
    return this.received.size;
  }

  get isComplete(): boolean {
    return this.received.size === this.info.chunkCount;
  }

  at(x: number, y: number, z: number): number {
    const [sizeX, sizeY, sizeZ] = this.info.size;
    if (x < 0 || y < 0 || z < 0 || x >= sizeX || y >= sizeY || z >= sizeZ) {
      return OUTSIDE;
    }
    return this.voxels[x + sizeX * (y + sizeY * z)]!;
  }

  /** Copies every voxel type as one byte, ordered by x, then y, then z. */
  copyTypes(): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(this.voxels);
  }

  apply(chunk: Chunk): void {
    const [chunkX, chunkY, chunkZ] = chunk.position;
    const [countX, countY, countZ] = this.chunkCounts;
    if (chunkX >= countX || chunkY >= countY || chunkZ >= countZ) {
      throw new Error("Chunk position is outside the region");
    }
    const edge = this.info.chunkEdge;
    const [sizeX, sizeY, sizeZ] = this.info.size;
    const chunkVolume = edge ** 3;

    let offset = 0;
    for (let i = 0; i < chunk.runs.length; i += 2) {
      const end = offset + chunk.runs[i]!;
      const type = chunk.runs[i + 1]!;
      if (end > chunkVolume) {
        throw new Error("Chunk has too many voxels");
      }
      for (; offset < end; offset++) {
        const x = chunkX * edge + (offset % edge);
        const y = chunkY * edge + (Math.floor(offset / edge) % edge);
        const z = chunkZ * edge + Math.floor(offset / (edge * edge));
        if (x < sizeX && y < sizeY && z < sizeZ) {
          this.voxels[x + sizeX * (y + sizeY * z)] = type;
        } else if (type !== VoxelType.AIR) {
          throw new Error("Chunk has solid voxels outside the region");
        }
      }
    }
    if (offset !== chunkVolume) {
      throw new Error("Chunk has too few voxels");
    }
    this.received.add(chunkX + countX * (chunkY + countY * chunkZ));
  }
}
