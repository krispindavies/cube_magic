import type * as THREE from "three/webgpu";
import { output, sRGBTransferOETF, vec4 } from "three/tsl";

/**
 * Makes a material write final sRGB colors. Every material in the scene needs this, because
 * RegionView turns off the conversion that Three.js would otherwise do afterward.
 */
export function writeScreenColors(material: THREE.NodeMaterial): void {
  const color = output as THREE.Node<"vec4">;
  material.outputNode = vec4(sRGBTransferOETF(color.rgb) as THREE.Node<"vec3">, color.a);
}
