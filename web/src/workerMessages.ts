import type { BlockMeshes } from "./mesher";
import type { RegionInfo } from "./protocol";

/** Messages from the region worker. The page sends the worker raw backend messages. */
export type WorkerMessage =
  | { readonly kind: "regionInfo"; readonly info: RegionInfo }
  | { readonly kind: "progress"; readonly received: number; readonly total: number }
  | { readonly kind: "blockMeshes"; readonly meshes: BlockMeshes }
  | { readonly kind: "complete" }
  | { readonly kind: "error"; readonly message: string };
