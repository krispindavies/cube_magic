// Decodes the region and builds its meshes away from the page, so that loading never freezes it.

import { buildChunkMeshes, type MeshData } from "./mesher";
import { decodeMessage } from "./protocol";
import { VoxelVolume } from "./voxelVolume";
import type { WorkerMessage } from "./workerMessages";

const PROGRESS_INTERVAL = 50;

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
  const [countX, countY, countZ] = region.chunkCounts;
  for (let z = 0; z < countZ; z++) {
    for (let y = 0; y < countY; y++) {
      for (let x = 0; x < countX; x++) {
        const meshes = buildChunkMeshes(region, [x, y, z]);
        if (meshes.solid !== null || meshes.water !== null) {
          send({ kind: "chunkMeshes", meshes }, [...buffersOf(meshes.solid), ...buffersOf(meshes.water)]);
        }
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
  // Faces depend on neighboring chunks, so wait until every chunk has arrived.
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
