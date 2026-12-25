import { VoxelType, type Vector3Tuple } from "./protocol";
import { TextureLayer } from "./textureLayers";
import { OUTSIDE, type VoxelVolume } from "./voxelVolume";

// The camera is always above what it looks at, so undersides are never drawn.

export interface MeshData {
  /** Feet, relative to the region's origin. */
  readonly positions: Float32Array<ArrayBuffer>;
  readonly normals: Float32Array<ArrayBuffer>;
  readonly uvs: Float32Array<ArrayBuffer>;
  readonly layers: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

/** A mesh ordered from the lowest level up, so that drawing less of it hides the top levels. */
export interface LeveledMeshData extends MeshData {
  /** For each level, the number of indices needed to draw everything up to and including it. */
  readonly levelEnds: Uint32Array<ArrayBuffer>;
}

export interface BlockMeshes {
  readonly solid: LeveledMeshData | null;
  readonly water: LeveledMeshData | null;
}

/** Extra meshes for viewing the region cut off above one level. */
export interface CutMeshes {
  readonly level: number;
  /** Tops of rock and walls that continue above the cut. */
  readonly solidTops: MeshData | null;
  readonly waterTops: MeshData | null;
  /** The levels just above the cut, nearest first, to be drawn translucent. */
  readonly ghosts: readonly (MeshData | null)[];
}

interface Side {
  readonly normal: Vector3Tuple;
  /** Direction from the bottom left corner to the bottom right, seen from outside. */
  readonly along: Vector3Tuple;
  /** Bottom left corner within the voxel. */
  readonly corner: Vector3Tuple;
}

const SIDES: readonly Side[] = [
  { normal: [1, 0, 0], along: [0, 1, 0], corner: [1, 0, 0] },
  { normal: [-1, 0, 0], along: [0, -1, 0], corner: [0, 1, 0] },
  { normal: [0, 1, 0], along: [-1, 0, 0], corner: [1, 1, 0] },
  { normal: [0, -1, 0], along: [1, 0, 0], corner: [0, 0, 0] },
];

const NO_FACE = -1;

/**
 * Distance in feet that each face extends past its edges. Where merged faces of different sizes
 * meet, rounding would otherwise leave gaps one pixel wide.
 */
export const FACE_OVERLAP = 0.02;

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly layers: number[] = [];
  private readonly indices: number[] = [];

  constructor(private readonly voxelSize: Vector3Tuple) {}

  get indexCount(): number {
    return this.indices.length;
  }

  addTop(x: number, y: number, z: number, width: number, depth: number, layer: number): void {
    this.addQuad([x, y, z + 1], [width, 0, 0], [0, depth, 0], [0, 0, 1], layer, width, 0, depth);
  }

  /** Adds the sides of a row of voxels, starting from the one at the bottom left seen from outside. */
  addSide(side: Side, x: number, y: number, z: number, length: number, layer: number): void {
    const [alongX, alongY] = side.along;
    // Voxels are half as tall as they are wide, so a side shows half a texture. Grass needs the
    // top half, which has the grass edge. Others alternate, so that the pattern continues upward.
    const vMin = layer === TextureLayer.GRASS_SIDE || z % 2 === 1 ? 0.5 : 0;
    this.addQuad(
      [x + side.corner[0], y + side.corner[1], z],
      [alongX * length, alongY * length, 0],
      [0, 0, 1],
      side.normal,
      layer,
      length,
      vMin,
      vMin + 0.5,
    );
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

  private addQuad(
    corner: Vector3Tuple,
    right: Vector3Tuple,
    up: Vector3Tuple,
    normal: Vector3Tuple,
    layer: number,
    uMax: number,
    vMin: number,
    vMax: number,
  ): void {
    const first = this.layers.length;
    // Counterclockwise seen from outside.
    for (const [r, u] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      for (let axis = 0; axis < 3; axis++) {
        const position = (corner[axis]! + right[axis]! * r + up[axis]! * u) * this.voxelSize[axis]!;
        const outward = Math.sign(right[axis]!) * (2 * r - 1) + Math.sign(up[axis]!) * (2 * u - 1);
        this.positions.push(position + outward * FACE_OVERLAP);
      }
      this.normals.push(...normal);
      this.uvs.push(uMax * r, u === 0 ? vMin : vMax);
      this.layers.push(layer);
    }
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
}

function isFaceVisible(type: number, neighbor: number): boolean {
  return (
    neighbor === OUTSIDE ||
    neighbor === VoxelType.AIR ||
    (neighbor === VoxelType.WATER && type !== VoxelType.WATER)
  );
}

function textureLayerFor(type: number, isTop: boolean): number {
  switch (type) {
    case VoxelType.STONE:
      return TextureLayer.STONE;
    case VoxelType.DIRT:
      return TextureLayer.DIRT;
    case VoxelType.GRASS:
      return isTop ? TextureLayer.GRASS_TOP : TextureLayer.GRASS_SIDE;
    case VoxelType.WATER:
      return TextureLayer.WATER;
    case VoxelType.CAVE_ROCK:
      return TextureLayer.CAVE_ROCK;
    case VoxelType.BRICK:
      return TextureLayer.BRICK;
    case VoxelType.FLAGSTONE:
      return TextureLayer.FLAGSTONE;
    default:
      throw new Error(`Unknown voxel type ${type}`);
  }
}

/** Reads the texture layer of the face to draw at a position, or NO_FACE. */
type FaceReader = (x: number, y: number) => number;

interface Area {
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
}

/** Adds upward faces, merging neighbors with the same texture into larger rectangles. */
function addTops(area: Area, z: number, read: FaceReader, builderFor: (layer: number) => MeshBuilder): void {
  const width = area.endX - area.startX;
  const depth = area.endY - area.startY;
  const faces = new Int16Array(width * depth);
  for (let y = 0; y < depth; y++) {
    for (let x = 0; x < width; x++) {
      faces[x + width * y] = read(area.startX + x, area.startY + y);
    }
  }
  for (let y = 0; y < depth; y++) {
    for (let x = 0; x < width; x++) {
      const layer = faces[x + width * y]!;
      if (layer === NO_FACE) {
        continue;
      }
      let endX = x + 1;
      while (endX < width && faces[endX + width * y] === layer) {
        endX++;
      }
      let endY = y + 1;
      while (endY < depth && faces.subarray(x + width * endY, endX + width * endY).every((face) => face === layer)) {
        endY++;
      }
      for (let row = y; row < endY; row++) {
        faces.fill(NO_FACE, x + width * row, endX + width * row);
      }
      builderFor(layer).addTop(area.startX + x, area.startY + y, z, endX - x, endY - y, layer);
    }
  }
}

/** Adds the faces on one side of each voxel, merging neighbors with the same texture into rows. */
function addSides(
  area: Area,
  z: number,
  side: Side,
  read: FaceReader,
  builderFor: (layer: number) => MeshBuilder,
): void {
  const isAlongX = side.along[0] !== 0;
  const direction = isAlongX ? side.along[0] : side.along[1];
  const [rowStart, rowEnd] = isAlongX ? [area.startY, area.endY] : [area.startX, area.endX];
  const [start, end] = isAlongX ? [area.startX, area.endX] : [area.startY, area.endY];
  const length = end - start;
  for (let row = rowStart; row < rowEnd; row++) {
    // Walk each row from left to right as seen from outside.
    const positionAt = (step: number) => (direction === 1 ? start + step : end - 1 - step);
    const readAt = (step: number) => (isAlongX ? read(positionAt(step), row) : read(row, positionAt(step)));
    let step = 0;
    while (step < length) {
      const layer = readAt(step);
      const first = step;
      step++;
      if (layer === NO_FACE) {
        continue;
      }
      while (step < length && readAt(step) === layer) {
        step++;
      }
      const position = positionAt(first);
      const [x, y] = isAlongX ? [position, row] : [row, position];
      builderFor(layer).addSide(side, x, y, z, step - first, layer);
    }
  }
}

function addVisibleSides(
  volume: VoxelVolume,
  area: Area,
  z: number,
  builderFor: (layer: number) => MeshBuilder,
): void {
  for (const side of SIDES) {
    const [normalX, normalY] = side.normal;
    const read = (x: number, y: number) => {
      const type = volume.at(x, y, z);
      return type !== VoxelType.AIR && isFaceVisible(type, volume.at(x + normalX, y + normalY, z))
        ? textureLayerFor(type, false)
        : NO_FACE;
    };
    addSides(area, z, side, read, builderFor);
  }
}

/** Builds meshes from the exposed faces of the voxels in an area, over the region's full height. */
export function buildBlockMeshes(volume: VoxelVolume, area: Area): BlockMeshes {
  const { size, voxelSize } = volume.info;
  const solid = new MeshBuilder(voxelSize);
  const water = new MeshBuilder(voxelSize);
  const solidEnds = new Uint32Array(size[2]);
  const waterEnds = new Uint32Array(size[2]);
  const builderFor = (layer: number) => (layer === TextureLayer.WATER ? water : solid);

  for (let z = 0; z < size[2]; z++) {
    const readTop = (x: number, y: number) => {
      const type = volume.at(x, y, z);
      return type !== VoxelType.AIR && isFaceVisible(type, volume.at(x, y, z + 1))
        ? textureLayerFor(type, true)
        : NO_FACE;
    };
    addTops(area, z, readTop, builderFor);
    addVisibleSides(volume, area, z, builderFor);
    solidEnds[z] = solid.indexCount;
    waterEnds[z] = water.indexCount;
  }
  const withEnds = (mesh: MeshData | null, levelEnds: Uint32Array<ArrayBuffer>) =>
    mesh === null ? null : { ...mesh, levelEnds };
  return { solid: withEnds(solid.build(), solidEnds), water: withEnds(water.build(), waterEnds) };
}

/** Builds the meshes that complete the region's block meshes when it is cut off above a level. */
export function buildCutMeshes(volume: VoxelVolume, level: number, ghostCount: number): CutMeshes {
  const { size, voxelSize } = volume.info;
  const area: Area = { startX: 0, startY: 0, endX: size[0], endY: size[1] };
  const isCovered = (x: number, y: number, z: number, type: number) => !isFaceVisible(type, volume.at(x, y, z + 1));

  const solidTops = new MeshBuilder(voxelSize);
  const waterTops = new MeshBuilder(voxelSize);
  const readCutTop = (x: number, y: number) => {
    const type = volume.at(x, y, level);
    if (type === VoxelType.AIR || !isCovered(x, y, level, type)) {
      return NO_FACE;
    }
    return type === VoxelType.WATER ? TextureLayer.WATER : TextureLayer.CUT;
  };
  addTops(area, level, readCutTop, (layer) => (layer === TextureLayer.WATER ? waterTops : solidTops));

  const isSolid = (type: number) => type !== VoxelType.AIR && type !== VoxelType.WATER;
  const isSolidUpTo = (x: number, y: number, top: number) => {
    for (let z = level; z <= top; z++) {
      if (!isSolid(volume.at(x, y, z))) {
        return false;
      }
    }
    return true;
  };

  const ghosts: (MeshData | null)[] = [];
  for (let z = level + 1; z <= level + ghostCount; z++) {
    const ghost = new MeshBuilder(voxelSize);
    if (z < size[2]) {
      const readTop = (x: number, y: number) => {
        const type = volume.at(x, y, z);
        if (type === VoxelType.AIR) {
          return NO_FACE;
        }
        if (type === VoxelType.WATER || !isCovered(x, y, z, type)) {
          return textureLayerFor(type, true);
        }
        // Over solid rock this would be dark on dark: invisible, but slow because it covers so much.
        return isSolidUpTo(x, y, z) ? NO_FACE : TextureLayer.CUT;
      };
      addTops(area, z, readTop, () => ghost);
      addVisibleSides(volume, area, z, () => ghost);
    }
    ghosts.push(ghost.build());
  }
  return { level, solidTops: solidTops.build(), waterTops: waterTops.build(), ghosts };
}
