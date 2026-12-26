import * as THREE from "three/webgpu";

import { CHARACTER_SIZES, colorOf, imageUrl, knownCharacters, type GameState, type KnownCharacter } from "./gameState";
import type { Vector3Tuple } from "./protocol";
import { writeScreenColors } from "./screenColors";

const BASE_THICKNESS_FT = 2 / 12;
/** Leaves a gap between the bases of neighboring characters. */
const BASE_FILL = 0.94;
const HIDDEN_OPACITY = 0.45;

/** Images stand upright until the camera looks down more steeply than this. */
const LEAN_START = THREE.MathUtils.degToRad(40);
const MAX_LEAN = THREE.MathUtils.degToRad(75);

/**
 * How far images lean back to stay readable, from 0 (upright) to 1 (furthest), given the angle in
 * radians at which the camera looks down.
 */
export function leanFor(cameraElevation: number): number {
  const progress = (cameraElevation - LEAN_START) / (Math.PI / 2 - LEAN_START);
  return Math.min(Math.max(progress, 0), 1);
}

/** Whether a character standing at a height is drawn. Its base rests on top of the level below. */
export function isCharacterShown(position: Vector3Tuple, level: number): boolean {
  return position[2] <= level + 1;
}

/** Everything drawn for one character. */
interface Figure {
  character: KnownCharacter;
  readonly group: THREE.Group;
  readonly base: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshLambertNodeMaterial>;
  readonly image: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
  readonly label: HTMLElement;
  /** The image being shown, or null for the placeholder. */
  imageUrl: string | null;
  /** Width divided by height. */
  aspect: number;
}

/** Draws the characters on the map, each as a colored base and an image that faces the camera. */
export class CharacterLayer {
  private readonly figures = new Map<number, Figure>();
  private readonly loader = new THREE.TextureLoader();
  private readonly placeholder = createPlaceholder();

  constructor(
    private readonly scene: THREE.Scene,
    /** Holds the names, which are page elements so that they stay sharp at any resolution. */
    private readonly labels: HTMLElement,
    private readonly voxelSize: Vector3Tuple,
  ) {}

  setState(state: GameState): void {
    const placed = knownCharacters(state).filter((character) => character.position !== null);
    const placedIds = new Set(placed.map((character) => character.id));
    for (const [id, figure] of this.figures) {
      if (!placedIds.has(id)) {
        this.removeFigure(id, figure);
      }
    }
    for (const character of placed) {
      const figure = this.figures.get(character.id) ?? this.addFigure(character);
      this.updateFigure(figure, character, colorOf(state, character.owner));
    }
  }

  /** Turns images toward the camera and moves names. Must be called before drawing each frame. */
  update(camera: THREE.PerspectiveCamera, level: number, viewWidth: number, viewHeight: number): void {
    // Every image turns the same way, so that they all stay upright on the screen.
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const heading = Math.atan2(right.y, right.x);
    const lean = leanFor(Math.asin(Math.min(Math.max(-direction.z, -1), 1)));
    const cutHeight = (level + 1) * this.voxelSize[2];

    for (const figure of this.figures.values()) {
      const { group, image, label, character } = figure;
      group.visible = character.position !== null && isCharacterShown(character.position, level);
      if (!group.visible) {
        label.hidden = true;
        continue;
      }
      // Stand the image up and lean it back, then turn it.
      image.rotation.set(Math.PI / 2 - MAX_LEAN * lean, 0, heading, "ZXY");
      // Leaning would push it into any wall behind it, so also raise it above the cut. This is
      // hard to notice from above.
      const wallHeight = Math.max(0, cutHeight - group.position.z);
      image.position.z = BASE_THICKNESS_FT + lean ** 2 * Math.min(wallHeight, image.scale.y);

      const top = new THREE.Vector3(0, image.scale.y, 0).applyEuler(image.rotation);
      const onScreen = top.add(image.position).add(group.position).project(camera);
      label.hidden = onScreen.z > 1 || Math.abs(onScreen.x) > 1.1 || Math.abs(onScreen.y) > 1.1;
      const x = ((onScreen.x + 1) / 2) * viewWidth;
      const y = ((1 - onScreen.y) / 2) * viewHeight;
      label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  /** Finds the nearest character a ray hits. */
  pick(raycaster: THREE.Raycaster): { readonly character: KnownCharacter; readonly distance: number } | null {
    let nearest: { character: KnownCharacter; distance: number } | null = null;
    for (const { group, base, image, character } of this.figures.values()) {
      if (!group.visible) {
        continue;
      }
      group.updateMatrixWorld();
      const hit = raycaster.intersectObjects([base, image], false)[0];
      if (hit !== undefined && (nearest === null || hit.distance < nearest.distance)) {
        nearest = { character, distance: hit.distance };
      }
    }
    return nearest;
  }

  private addFigure(character: KnownCharacter): Figure {
    // Unit sized, so that changing a character's size only changes the scale.
    const baseGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 40).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const base = new THREE.Mesh(baseGeometry, new THREE.MeshLambertNodeMaterial());
    const imageGeometry = new THREE.PlaneGeometry().translate(0, 0.5, 0);
    const imageMaterial = new THREE.MeshBasicNodeMaterial({ map: this.placeholder, side: THREE.DoubleSide });
    // Cutting out transparent areas, rather than blending them, lets images overlap in any order.
    imageMaterial.alphaTest = 0.5;
    const image = new THREE.Mesh(imageGeometry, imageMaterial);
    writeScreenColors(base.material);
    writeScreenColors(image.material);

    const group = new THREE.Group();
    group.add(base, image);
    this.scene.add(group);
    const label = document.createElement("div");
    label.className = "character-name";
    label.hidden = true;
    this.labels.append(label);

    const figure: Figure = { character, group, base, image, label, imageUrl: null, aspect: 0.5 };
    this.figures.set(character.id, figure);
    return figure;
  }

  private updateFigure(figure: Figure, character: KnownCharacter, color: string): void {
    figure.character = character;
    const [x, y, z] = character.position ?? [0, 0, 0];
    const { baseFeet } = CHARACTER_SIZES[character.size];
    figure.group.position.set(
      x * this.voxelSize[0] + baseFeet / 2,
      y * this.voxelSize[1] + baseFeet / 2,
      z * this.voxelSize[2],
    );
    figure.base.scale.set(baseFeet * BASE_FILL, baseFeet * BASE_FILL, BASE_THICKNESS_FT);
    figure.base.material.color.set(color);
    figure.label.textContent = character.name;
    figure.label.classList.toggle("concealed", !character.visible);

    // Multiplying by the opacity must not push the image below its cutout limit.
    const opacity = character.visible ? 1 : HIDDEN_OPACITY;
    for (const material of [figure.base.material, figure.image.material]) {
      material.opacity = opacity;
      material.transparent = !character.visible;
    }
    figure.image.material.alphaTest = 0.5 * opacity;

    const url = imageUrl(character);
    if (url !== figure.imageUrl) {
      figure.imageUrl = url;
      this.showTexture(figure, this.placeholder, 0.5);
      if (url !== null) {
        this.loadImage(figure, url);
      }
    }
    this.fitImage(figure);
  }

  private loadImage(figure: Figure, url: string): void {
    this.loader.load(url, (loaded) => {
      if (figure.imageUrl !== url || !this.figures.has(figure.character.id)) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      const { width, height } = loaded.image as { width: number; height: number };
      this.showTexture(figure, loaded, width / height);
      this.fitImage(figure);
    });
  }

  private showTexture(figure: Figure, texture: THREE.Texture, aspect: number): void {
    const previous = figure.image.material.map;
    if (previous !== null && previous !== this.placeholder && previous !== texture) {
      previous.dispose();
    }
    figure.image.material.map = texture;
    figure.image.material.needsUpdate = true;
    figure.aspect = aspect;
  }

  /** Makes the image as large as its size allows, without distorting it. */
  private fitImage(figure: Figure): void {
    const { baseFeet, heightFeet } = CHARACTER_SIZES[figure.character.size];
    const height = Math.min(heightFeet, baseFeet / figure.aspect);
    figure.image.scale.set(height * figure.aspect, height, 1);
  }

  private removeFigure(id: number, figure: Figure): void {
    this.figures.delete(id);
    this.scene.remove(figure.group);
    this.showTexture(figure, this.placeholder, 0.5);
    for (const mesh of [figure.base, figure.image]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    figure.label.remove();
  }
}

/** Draws a simple figure for characters without an image. */
function createPlaceholder(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.fillStyle = "#c8c8d0";
    context.strokeStyle = "#50505a";
    context.lineWidth = 6;
    context.beginPath();
    context.roundRect(18, 100, 92, 152, [44, 44, 8, 8]);
    context.fill();
    context.stroke();
    context.beginPath();
    context.arc(64, 56, 42, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
  const result = new THREE.CanvasTexture(canvas);
  result.colorSpace = THREE.SRGBColorSpace;
  return result;
}
