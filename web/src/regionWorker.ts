// Decodes the region and builds its meshes away from the page, so that loading never freezes it.

import { buildBlockMeshes, buildCutMeshes, type MeshData } from "./mesher";
import { decodeMessage } from "./protocol";
import { VoxelVolume } from "./voxelVolume";
import type { WorkerMessage, WorkerRequest } from "./workerMessages";

const PROGRESS_INTERVAL = 50;

/**
 * Width of the terrain blocks that are drawn together, in voxels. Blocks span the region's full
 * height. Larger blocks need fewer draws, but skip less terrain outside the camera's view.
 */
const BLOCK_EDGE = 40;

/** Number of translucent levels above the cut. */
const GHOST_COUNT = 2;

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
  const [sizeX, sizeY] = region.info.size;
  for (let y = 0; y < sizeY; y += BLOCK_EDGE) {
    for (let x = 0; x < sizeX; x += BLOCK_EDGE) {
      const meshes = buildBlockMeshes(region, {
        startX: x,
        startY: y,
        endX: Math.min(x + BLOCK_EDGE, sizeX),
        endY: Math.min(y + BLOCK_EDGE, sizeY),
      });
      if (meshes.solid !== null || meshes.water !== null) {
        send({ kind: "blockMeshes", meshes }, [...buffersOf(meshes.solid), ...buffersOf(meshes.water)]);
      }
    }
  }
}

function sendCutMeshes(level: number): void {
  if (volume === undefined || !volume.isComplete) {
    throw new Error("Asked to show a level before the region was loaded");
  }
  const meshes = buildCutMeshes(volume, level, GHOST_COUNT);
  const parts = [meshes.solidTops, meshes.waterTops, ...meshes.ghosts];
  send({ kind: "cutMeshes", meshes }, parts.flatMap(buffersOf));
}

function handleBackendMessage(buffer: ArrayBuffer): void {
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

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    if (event.data instanceof ArrayBuffer) {
      handleBackendMessage(event.data);
    } else {
      sendCutMeshes(event.data.level);
    }
  } catch (error) {
    send({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
