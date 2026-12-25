import { VoxelType, type Vector3Tuple } from "./protocol";
import { TextureLayer } from "./textureLayers";
import { OUTSIDE, type VoxelVolume } from "./voxelVolume";

export interface MeshData {
  /** Feet, relative to the region's origin. */
  readonly positions: Float32Array<ArrayBuffer>;
  readonly normals: Float32Array<ArrayBuffer>;
  readonly uvs: Float32Array<ArrayBuffer>;
  readonly layers: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

export interface ChunkMeshes {
  readonly solid: MeshData | null;
  readonly water: MeshData | null;
}

interface Face {
  readonly normal: Vector3Tuple;
  /** Counterclockwise seen from outside. Side faces start with their two bottom corners. */
  readonly corners: readonly [Vector3Tuple, Vector3Tuple, Vector3Tuple, Vector3Tuple];
}

const FACES: readonly Face[] = [
  { normal: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]] },
  { normal: [0, 1, 0], corners: [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]] },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]] },
];

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly layers: number[] = [];
  private readonly indices: number[] = [];

  constructor(private readonly voxelSize: Vector3Tuple) {}

  addFace(face: Face, x: number, y: number, z: number, layer: number, vMin: number, vMax: number): void {
    const first = this.layers.length;
    for (const [cornerX, cornerY, cornerZ] of face.corners) {
      this.positions.push(
        (x + cornerX) * this.voxelSize[0],
        (y + cornerY) * this.voxelSize[1],
        (z + cornerZ) * this.voxelSize[2],
      );
      this.normals.push(...face.normal);
      this.layers.push(layer);
    }
    this.uvs.push(0, vMin, 1, vMin, 1, vMax, 0, vMax);
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  build(): MeshData | null {
    if (this.indices.length === 0) {
      return null;
    }
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      layers: new Float32Array(this.layers),
      indices: new Uint32Array(this.indices),
    };
  }
}

function isFaceVisible(type: number, neighbor: number, face: Face): boolean {
  if (neighbor === OUTSIDE) {
    // The camera cannot go below the region.
    return face.normal[2] !== -1;
  }
  return neighbor === VoxelType.AIR || (neighbor === VoxelType.WATER && type !== VoxelType.WATER);
}

function layerFor(type: number, face: Face): number {
  switch (type) {
    case VoxelType.STONE:
      return TextureLayer.STONE;
    case VoxelType.DIRT:
      return TextureLayer.DIRT;
    case VoxelType.WATER:
      return TextureLayer.WATER;
    case VoxelType.GRASS:
      if (face.normal[2] === 0) {
        return TextureLayer.GRASS_SIDE;
      }
      return face.normal[2] === 1 ? TextureLayer.GRASS_TOP : TextureLayer.DIRT;
    default:
      throw new Error(`Unknown voxel type ${type}`);
  }
}

/** Builds meshes from the exposed faces of one chunk. */
export function buildChunkMeshes(volume: VoxelVolume, chunkPosition: Vector3Tuple): ChunkMeshes {
  const { chunkEdge, size, voxelSize } = volume.info;
  const solid = new MeshBuilder(voxelSize);
  const water = new MeshBuilder(voxelSize);
  const start = chunkPosition.map((position) => position * chunkEdge) as [number, number, number];
  const end = start.map((first, axis) => Math.min(first + chunkEdge, size[axis]!)) as [number, number, number];

  for (let z = start[2]; z < end[2]; z++) {
    for (let y = start[1]; y < end[1]; y++) {
      for (let x = start[0]; x < end[0]; x++) {
        const type = volume.at(x, y, z);
        if (type === VoxelType.AIR) {
          continue;
        }
        const builder = type === VoxelType.WATER ? water : solid;
        for (const face of FACES) {
          const [normalX, normalY, normalZ] = face.normal;
          if (!isFaceVisible(type, volume.at(x + normalX, y + normalY, z + normalZ), face)) {
            continue;
          }
          const layer = layerFor(type, face);
          let vMin = 0;
          let vMax = 1;
          if (normalZ === 0) {
            // Voxels are half as tall as they are wide, so a side shows half a texture. Grass
            // needs the top half, which has the grass edge. Others alternate to hide the seam.
            vMin = layer === TextureLayer.GRASS_SIDE || z % 2 === 1 ? 0.5 : 0;
            vMax = vMin + 0.5;
          }
          builder.addFace(face, x, y, z, layer, vMin, vMax);
        }
      }
    }
  }
  return { solid: solid.build(), water: water.build() };
}
