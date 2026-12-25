// Decoder for the backend's binary messages. The format is described in
// include/cube_magic/protocol.hpp.

export const PROTOCOL_VERSION = 2;

export const MessageType = { REGION_INFO: 1, CHUNK: 2 } as const;

export const VoxelType = {
  AIR: 0,
  STONE: 1,
  DIRT: 2,
  GRASS: 3,
  WATER: 4,
  CAVE_ROCK: 5,
  BRICK: 6,
  FLAGSTONE: 7,
} as const;

export type Vector3Tuple = readonly [x: number, y: number, z: number];

export interface RegionInfo {
  readonly kind: "regionInfo";
  readonly chunkEdge: number;
  /** Region size in voxels. */
  readonly size: Vector3Tuple;
  /** Highest level to show at first. A level is one layer of voxels, counted from 0. */
  readonly startingLevel: number;
  /** Voxel edge lengths in feet. */
  readonly voxelSize: Vector3Tuple;
  readonly chunkCount: number;
}

export interface Chunk {
  readonly kind: "chunk";
  /** Position in chunks. */
  readonly position: Vector3Tuple;
  /** Alternating run length and voxel type. */
  readonly runs: Uint16Array;
}

const REGION_INFO_BYTES = 28;
const CHUNK_HEADER_BYTES = 8;
const RUN_BYTES = 4;

export function decodeMessage(buffer: ArrayBuffer): RegionInfo | Chunk {
  const view = new DataView(buffer);
  if (view.byteLength === 0) {
    throw new Error("Received an empty message");
  }
  const type = view.getUint8(0);
  switch (type) {
    case MessageType.REGION_INFO:
      return decodeRegionInfo(view);
    case MessageType.CHUNK:
      return decodeChunk(view);
    default:
      throw new Error(`Unknown message type ${type}`);
  }
}

function decodeRegionInfo(view: DataView): RegionInfo {
  // Check the version first, because other versions may have a different length.
  const version = view.byteLength > 1 ? view.getUint8(1) : undefined;
  if (version !== PROTOCOL_VERSION) {
    throw new Error(`Backend uses protocol version ${version}, but this page needs ${PROTOCOL_VERSION}`);
  }
  if (view.byteLength !== REGION_INFO_BYTES) {
    throw new Error("Region info has the wrong length");
  }
  const size = [view.getUint16(4, true), view.getUint16(6, true), view.getUint16(8, true)] as const;
  const startingLevel = view.getUint16(10, true);
  if (startingLevel >= size[2]) {
    throw new Error("Starting level is outside the region");
  }
  return {
    kind: "regionInfo",
    chunkEdge: view.getUint16(2, true),
    size,
    startingLevel,
    voxelSize: [view.getFloat32(12, true), view.getFloat32(16, true), view.getFloat32(20, true)],
    chunkCount: view.getUint32(24, true),
  };
}

function decodeChunk(view: DataView): Chunk {
  const runBytes = view.byteLength - CHUNK_HEADER_BYTES;
  if (runBytes <= 0 || runBytes % RUN_BYTES !== 0) {
    throw new Error("Chunk has the wrong length");
  }
  const runs = new Uint16Array(runBytes / 2);
  for (let i = 0; i < runs.length; i++) {
    runs[i] = view.getUint16(CHUNK_HEADER_BYTES + i * 2, true);
  }
  return {
    kind: "chunk",
    position: [view.getUint16(2, true), view.getUint16(4, true), view.getUint16(6, true)],
    runs,
  };
}
