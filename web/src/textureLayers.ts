/** Layers of the terrain texture array. */
export const TextureLayer = {
  STONE: 0,
  DIRT: 1,
  GRASS_TOP: 2,
  GRASS_SIDE: 3,
  WATER: 4,
  CAVE_ROCK: 5,
  BRICK: 6,
  FLAGSTONE: 7,
  /** Rock or wall sliced by the level cut. */
  CUT: 8,
} as const;

export const TEXTURE_EDGE = 16;

type Color = readonly [red: number, green: number, blue: number];

const STONE: Color = [128, 128, 130];
const DIRT: Color = [134, 96, 67];
const GRASS: Color = [98, 156, 62];
const WATER: Color = [52, 104, 196];
const CAVE_ROCK: Color = [104, 92, 84];
const BRICK: Color = [142, 134, 126];
const BRICK_MORTAR: Color = [92, 86, 80];
const FLAGSTONE: Color = [156, 150, 138];
const FLAGSTONE_GAP: Color = [112, 106, 98];
const CUT: Color = [44, 42, 48];

/** Repeatable value in [0, 1) for a pixel. */
function pixelNoise(x: number, y: number, layer: number): number {
  let hash = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77) ^ Math.imul(layer + 1, 0xc2b2ae3d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x27d4eb2f);
  hash ^= hash >>> 13;
  return (hash >>> 0) / 2 ** 32;
}

function colorAt(x: number, y: number, layer: number): { color: Color; contrast: number } {
  switch (layer) {
    case TextureLayer.STONE:
      return { color: STONE, contrast: 0.22 };
    case TextureLayer.DIRT:
      return { color: DIRT, contrast: 0.28 };
    case TextureLayer.GRASS_TOP:
      return { color: GRASS, contrast: 0.24 };
    case TextureLayer.GRASS_SIDE: {
      // Row 0 is the bottom. Grass hangs down by an uneven 2 to 4 pixels.
      const grassRows = 2 + Math.floor(pixelNoise(x, 0, 99) * 3);
      return y >= TEXTURE_EDGE - grassRows
        ? { color: GRASS, contrast: 0.24 }
        : { color: DIRT, contrast: 0.28 };
    }
    case TextureLayer.WATER:
      return { color: WATER, contrast: 0.08 };
    case TextureLayer.CAVE_ROCK:
      return { color: CAVE_ROCK, contrast: 0.3 };
    case TextureLayer.BRICK: {
      // Rows of bricks 4 pixels tall and 8 wide, with every other row shifted by half a brick.
      const shift = Math.floor(y / 4) % 2 === 0 ? 0 : 4;
      const isMortar = y % 4 === 0 || (x + shift) % 8 === 0;
      return { color: isMortar ? BRICK_MORTAR : BRICK, contrast: 0.16 };
    }
    case TextureLayer.FLAGSTONE:
      // One slab per 5 ft square, which also shows the movement grid.
      return { color: x === 0 || y === 0 ? FLAGSTONE_GAP : FLAGSTONE, contrast: 0.14 };
    case TextureLayer.CUT:
      return { color: CUT, contrast: 0.1 };
    default:
      throw new Error(`Unknown texture layer ${layer}`);
  }
}

/** Generates RGBA pixels for every layer, so no image assets are needed. */
export function generateTexturePixels(): Uint8Array<ArrayBuffer> {
  const layerCount = Object.keys(TextureLayer).length;
  const pixels = new Uint8Array(TEXTURE_EDGE * TEXTURE_EDGE * layerCount * 4);
  let offset = 0;
  for (let layer = 0; layer < layerCount; layer++) {
    for (let y = 0; y < TEXTURE_EDGE; y++) {
      for (let x = 0; x < TEXTURE_EDGE; x++) {
        const { color, contrast } = colorAt(x, y, layer);
        const brightness = 1 + (pixelNoise(x, y, layer) - 0.5) * contrast;
        for (const channel of color) {
          pixels[offset++] = Math.min(255, Math.round(channel * brightness));
        }
        pixels[offset++] = 255;
      }
    }
  }
  return pixels;
}
