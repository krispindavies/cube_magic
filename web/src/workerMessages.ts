import type { BlockMeshes, CutMeshes } from "./mesher";
import type { RegionInfo } from "./protocol";

/** Asks the region worker for the meshes needed to cut the region off above a level. */
export interface CutRequest {
  readonly kind: "cut";
  readonly level: number;
}

/** Messages to the region worker. Array buffers are raw messages from the backend. */
export type WorkerRequest = ArrayBuffer | CutRequest;

/** Messages from the region worker. */
export type WorkerMessage =
  | { readonly kind: "regionInfo"; readonly info: RegionInfo }
  | { readonly kind: "progress"; readonly received: number; readonly total: number }
  | { readonly kind: "blockMeshes"; readonly meshes: BlockMeshes }
  | { readonly kind: "complete"; readonly voxelTypes: Uint8Array<ArrayBuffer> }
  | { readonly kind: "cutMeshes"; readonly meshes: CutMeshes }
  | { readonly kind: "error"; readonly message: string };
