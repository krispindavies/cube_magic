import * as THREE from "three/webgpu";
import { attribute, texture, uv } from "three/tsl";
import { MapControls } from "three/addons/controls/MapControls.js";

import { panOffset, type KeyboardInput } from "./keyboardCamera";
import type { BlockMeshes, CutMeshes, LeveledMeshData, MeshData } from "./mesher";
import type { RegionInfo } from "./protocol";
import { HIGHEST_QUALITY, type QualityLevel } from "./quality";
import { writeScreenColors } from "./screenColors";
import { generateTexturePixels, TEXTURE_EDGE, TextureLayer } from "./textureLayers";

const SKY_COLOR = 0x9cc7e8;
/** Shown around the region while its top levels are hidden. */
const CUTAWAY_COLOR = 0x1b1a20;
const WATER_OPACITY = 0.72;
/** Fraction of the way the view moves toward a newly shown level in one second. */
const LEVEL_FOLLOW_RATE = 0.9999;
const TURN_RADIANS_PER_SECOND = 1.6;
const MAX_PIXEL_RATIO = 2;
const SMOOTHING_SAMPLES = 4;
const UP = new THREE.Vector3(0, 0, 1);

interface LeveledMesh {
  readonly mesh: THREE.Mesh;
  readonly levelEnds: Uint32Array;
}

/** Draws to a multisampled image, which is then copied to the screen. */
interface Smoothing {
  readonly target: THREE.RenderTarget;
  readonly copyMaterial: THREE.NodeMaterial;
  readonly screenCopy: THREE.QuadMesh;
}

/**
 * The 3D view of a region. One unit is one foot, and Z is up.
 *
 * Materials write final sRGB colors themselves (see writeScreenColors). Otherwise Three.js draws
 * to a high-precision image and then copies it to the screen, which is slow on older GPUs.
 */
export class RegionView {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  /** Called before each frame is drawn, once the camera is in place. */
  onBeforeDraw: (camera: THREE.PerspectiveCamera) => void = () => {};
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 2, 6000);
  private readonly controls: MapControls;
  private readonly bounds = new THREE.Box3();
  private readonly solidMaterial: THREE.MeshLambertNodeMaterial;
  private readonly waterMaterial: THREE.MeshLambertNodeMaterial;
  private readonly blocks: LeveledMesh[] = [];
  private cutMeshes: THREE.Mesh[] = [];
  private info: RegionInfo | null = null;
  private level = 0;
  /** Height the view is moving toward, in feet. */
  private targetHeight = 0;
  /** Used while edge smoothing is on. */
  private smoothing: Smoothing | null = null;
  private quality = HIGHEST_QUALITY;
  /** What the last frame drew, not counting the copy to the screen. */
  sceneStats = { drawCalls: 0, triangles: 0 };

  /** Calls onGraphicsLost if the browser takes the GPU away, after which nothing can be drawn. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    forceWebGL: boolean,
    private readonly onGraphicsLost: () => void,
  ) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL });
    // Turns off the conversion Three.js would do, because materials already did it.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.setBackground(SKY_COLOR);

    const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    sun.position.set(0.45, -0.7, 1);
    const sky = new THREE.HemisphereLight(0xdcecff, 0x8a7a68, 1.5);
    // Hemisphere lights point along their position, which defaults to Y.
    sky.position.copy(UP);
    this.scene.add(sun, sky);

    const terrainTexture = createTerrainTexture();
    this.solidMaterial = createTerrainMaterial(terrainTexture);
    this.waterMaterial = createTranslucentMaterial(terrainTexture, WATER_OPACITY);

    // The controls read the up direction when they are created.
    this.camera.up.copy(UP);
    this.controls = new MapControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 40;
    this.controls.maxDistance = 2500;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(82);
  }

  get backendName(): string {
    return "isWebGPUBackend" in this.renderer.backend ? "WebGPU" : "WebGL 2";
  }

  get target(): THREE.Vector3 {
    return this.controls.target;
  }

  /** Highest level drawn at full opacity. */
  get shownLevel(): number {
    return this.level;
  }

  async initialize(): Promise<void> {
    await this.renderer.init();
    const handleLoss = () => {
      void this.renderer.setAnimationLoop(null);
      this.onGraphicsLost();
    };
    this.renderer.onDeviceLost = handleLoss;
    // Three.js does not report losses marked "destroyed", but we never destroy the device.
    const { device } = this.renderer.backend as { device?: { lost: Promise<unknown> } };
    void device?.lost.then(handleLoss);
    this.resize();
  }

  setQuality(quality: QualityLevel): void {
    this.quality = quality;
    this.resize();
  }

  resize(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * this.quality.resolutionScale);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.updateSmoothing();
  }

  showRegion(info: RegionInfo): void {
    const size = new THREE.Vector3(...info.size).multiply(new THREE.Vector3(...info.voxelSize));
    this.bounds.set(new THREE.Vector3(), size);
    this.info = info;
    this.level = info.startingLevel;
    this.targetHeight = this.heightFor(this.level);
    this.controls.target.set(size.x / 2, size.y / 2, this.targetHeight);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(0, -size.y * 0.42, size.y * 0.3));
    this.controls.update();
  }

  addBlock(meshes: BlockMeshes): void {
    this.addLeveledMesh(meshes.solid, this.solidMaterial);
    this.addLeveledMesh(meshes.water, this.waterMaterial);
  }

  /** Hides everything above a level. */
  showLevel(meshes: CutMeshes): void {
    this.level = meshes.level;
    for (const block of this.blocks) {
      showUpTo(block, this.level);
    }

    for (const mesh of this.cutMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.cutMeshes = [];
    this.addCutMesh(meshes.solidTops, this.solidMaterial);
    this.addCutMesh(meshes.waterTops, this.waterMaterial);

    this.targetHeight = this.heightFor(this.level);
    this.setBackground(this.isCut(this.level) ? CUTAWAY_COLOR : SKY_COLOR);
  }

  /** Moves the view to a point on the map, in feet, keeping its angle and distance. */
  lookAt(x: number, y: number, height: number): void {
    const { target } = this.controls;
    this.camera.position.x += x - target.x;
    this.camera.position.y += y - target.y;
    target.x = x;
    target.y = y;
    this.targetHeight = height;
  }

  /** A ray in feet through a position on the page. */
  rayThrough(clientX: number, clientY: number): THREE.Raycaster {
    const bounds = this.canvas.getBoundingClientRect();
    const position = new THREE.Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((clientY - bounds.top) / bounds.height) * 2,
    );
    this.camera.updateMatrixWorld();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(position, this.camera);
    return raycaster;
  }

  render(input: KeyboardInput, seconds: number): void {
    this.applyKeyboard(input, seconds);
    this.followLevel(seconds);
    this.controls.update(seconds);
    this.keepTargetInBounds();
    this.camera.updateMatrixWorld();
    this.onBeforeDraw(this.camera);
    this.renderer.setRenderTarget(this.smoothing?.target ?? null);
    this.renderer.render(this.scene, this.camera);
    const { drawCalls, triangles } = this.renderer.info.render;
    this.sceneStats = { drawCalls, triangles };
    if (this.smoothing !== null) {
      this.renderer.setRenderTarget(null);
      this.smoothing.screenCopy.render(this.renderer);
    }
  }

  private setBackground(color: number): void {
    this.scene.background = new THREE.Color().setHex(color, THREE.LinearSRGBColorSpace);
  }

  private addLeveledMesh(data: LeveledMeshData | null, material: THREE.Material): void {
    if (data === null) {
      return;
    }
    const block = { mesh: createMesh(data, material), levelEnds: data.levelEnds };
    showUpTo(block, this.level);
    this.blocks.push(block);
    this.scene.add(block.mesh);
  }

  private addCutMesh(data: MeshData | null, material: THREE.Material): void {
    if (data === null) {
      return;
    }
    const mesh = createMesh(data, material);
    this.cutMeshes.push(mesh);
    this.scene.add(mesh);
  }

  private isCut(level: number): boolean {
    return this.info !== null && level < this.info.size[2] - 1;
  }

  /** Height in feet to look at while a level is shown. */
  private heightFor(level: number): number {
    if (this.info === null) {
      return 0;
    }
    const levelHeight = this.info.voxelSize[2];
    const uncutHeight = this.info.size[2] * levelHeight * 0.4;
    // Regions that start uncut have open sky on top, so stay near the ground until the cut reaches it.
    const followsCut = this.isCut(this.info.startingLevel);
    const cutHeight = (level + 1) * levelHeight;
    return followsCut ? cutHeight : Math.min(cutHeight, uncutHeight);
  }

  private followLevel(seconds: number): void {
    const remaining = this.targetHeight - this.controls.target.z;
    const step = Math.abs(remaining) < 0.01 ? remaining : remaining * (1 - (1 - LEVEL_FOLLOW_RATE) ** seconds);
    this.controls.target.z += step;
    this.camera.position.z += step;
  }

  private updateSmoothing(): void {
    if (!this.quality.smoothEdges) {
      this.smoothing?.target.dispose();
      this.smoothing?.copyMaterial.dispose();
      this.smoothing = null;
      return;
    }
    const { width, height } = this.renderer.domElement;
    if (this.smoothing === null) {
      this.smoothing = createSmoothing(width, height);
    } else {
      this.smoothing.target.setSize(width, height);
    }
  }

  private applyKeyboard(input: KeyboardInput, seconds: number): void {
    const { target } = this.controls;
    const toCamera = this.camera.position.clone().sub(target);
    const [panX, panY] = panOffset(input, -toCamera.x, -toCamera.y, toCamera.length(), seconds);
    target.x += panX;
    target.y += panY;
    toCamera.applyAxisAngle(UP, -input.turn * TURN_RADIANS_PER_SECOND * seconds);
    this.camera.position.copy(target).add(toCamera);
  }

  private keepTargetInBounds(): void {
    if (this.bounds.isEmpty()) {
      return;
    }
    const clamped = this.controls.target.clone().clamp(this.bounds.min, this.bounds.max);
    this.camera.position.add(clamped).sub(this.controls.target);
    this.controls.target.copy(clamped);
  }
}

function createSmoothing(width: number, height: number): Smoothing {
  const target = new THREE.RenderTarget(width, height, { samples: SMOOTHING_SAMPLES });
  const copyMaterial = new THREE.NodeMaterial();
  copyMaterial.fragmentNode = texture(target.texture);
  copyMaterial.depthTest = false;
  copyMaterial.depthWrite = false;
  return { target, copyMaterial, screenCopy: new THREE.QuadMesh(copyMaterial) };
}

function showUpTo(block: LeveledMesh, level: number): void {
  const count = block.levelEnds[level] ?? 0;
  block.mesh.geometry.setDrawRange(0, count);
  block.mesh.visible = count > 0;
}

function createTerrainTexture(): THREE.DataArrayTexture {
  const layerCount = Object.keys(TextureLayer).length;
  const result = new THREE.DataArrayTexture(generateTexturePixels(), TEXTURE_EDGE, TEXTURE_EDGE, layerCount);
  result.colorSpace = THREE.SRGBColorSpace;
  // Sharp pixels up close, smooth without shimmering far away.
  result.magFilter = THREE.NearestFilter;
  result.minFilter = THREE.LinearMipmapLinearFilter;
  result.generateMipmaps = true;
  // Merged faces repeat the texture once per voxel.
  result.wrapS = THREE.RepeatWrapping;
  result.wrapT = THREE.RepeatWrapping;
  result.needsUpdate = true;
  return result;
}

function createTerrainMaterial(terrainTexture: THREE.DataArrayTexture): THREE.MeshLambertNodeMaterial {
  const material = new THREE.MeshLambertNodeMaterial();
  material.colorNode = texture(terrainTexture, uv()).depth(attribute<"float">("layer", "float").round().toInt()).rgb;
  writeScreenColors(material);
  return material;
}

function createTranslucentMaterial(
  terrainTexture: THREE.DataArrayTexture,
  opacity: number,
): THREE.MeshLambertNodeMaterial {
  const material = createTerrainMaterial(terrainTexture);
  material.transparent = true;
  material.opacity = opacity;
  material.depthWrite = false;
  return material;
}

function createMesh(data: MeshData, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(data.uvs, 2));
  geometry.setAttribute("layer", new THREE.BufferAttribute(data.layers, 1));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  // Three.js uses the bounding sphere to skip blocks outside the camera's view.
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  return mesh;
}
