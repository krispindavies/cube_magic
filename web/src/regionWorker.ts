// Decodes the region and builds its meshes away from the page, so that loading never freezes it.

import { buildBlockMeshes, type MeshData } from "./mesher";
import { decodeMessage } from "./protocol";
import { VoxelVolume } from "./voxelVolume";
import type { WorkerMessage } from "./workerMessages";

const PROGRESS_INTERVAL = 50;

/**
 * Width of the terrain blocks that are drawn together, in voxels. Blocks span the region's full
 * height. Larger blocks need fewer draws, but skip less terrain outside the camera's view.
 */
const BLOCK_EDGE = 40;

let volume: VoxelVolume | undefined;

function send(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

function buffersOf(mesh: MeshData | null): Transferable[] {
  return mesh === null
    ? []
    : [mesh.positions, mesh.normals, mesh.uvs, mesh.layers, mesh.indices].map((array) => array.buffer);
}

function buildAllMeshes(region: VoxelVolume): void {
  const [sizeX, sizeY, sizeZ] = region.info.size;
  for (let y = 0; y < sizeY; y += BLOCK_EDGE) {
    for (let x = 0; x < sizeX; x += BLOCK_EDGE) {
      const end = [Math.min(x + BLOCK_EDGE, sizeX), Math.min(y + BLOCK_EDGE, sizeY), sizeZ] as const;
      const meshes = buildBlockMeshes(region, [x, y, 0], end);
      if (meshes.solid !== null || meshes.water !== null) {
        send({ kind: "blockMeshes", meshes }, [...buffersOf(meshes.solid), ...buffersOf(meshes.water)]);
      }
    }
  }
}

function handle(buffer: ArrayBuffer): void {
  const message = decodeMessage(buffer);
  if (message.kind === "regionInfo") {
    volume = new VoxelVolume(message);
    send({ kind: "regionInfo", info: message });
    return;
  }
  if (volume === undefined) {
    throw new Error("Received a chunk before the region info");
  }
  const wasComplete = volume.isComplete;
  volume.apply(message);
  if (volume.receivedCount % PROGRESS_INTERVAL === 0 || volume.isComplete) {
    send({ kind: "progress", received: volume.receivedCount, total: volume.info.chunkCount });
  }
  // Faces depend on neighboring voxels, so wait until every chunk has arrived.
  if (volume.isComplete && !wasComplete) {
    buildAllMeshes(volume);
    send({ kind: "complete" });
  }
}

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    handle(event.data);
  } catch (error) {
    send({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
