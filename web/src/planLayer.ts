import * as THREE from "three/webgpu";

import { CHARACTER_SIZES, knownCharacters, type GameState, type KnownCharacter } from "./gameState";
import type { Vector3Tuple } from "./protocol";
import { writeScreenColors } from "./screenColors";

const LINE_WIDTH_FT = 0.7;
/** Lines are drawn this far above the ground. */
const LINE_HEIGHT_FT = 2;
const ARROW_LENGTH_FT = 4;
const ARROW_WIDTH_FT = 3;
const TILE_SIZE_VOXELS = 1;

/** One queued action, ready to draw. Points are in feet. */
export interface PlanStep {
  readonly kind: "move" | "attack" | "castSphere";
  /** Where the line starts, or the center of the sphere. */
  readonly from: Vector3Tuple;
  /** Where the line ends, or a point on the sphere. */
  readonly to: Vector3Tuple;
  readonly distanceFeet: number;
  /** The lower of the two ends, in voxels. Used to hide steps above the chosen level. */
  readonly lowestZ: number;
}

/**
 * Works out what to draw for a character's queue. Each action starts from where the moves before it
 * would leave the character.
 */
export function planSteps(character: KnownCharacter, voxelSize: Vector3Tuple): PlanStep[] {
  if (character.position === null) {
    return [];
  }
  const baseVoxels = CHARACTER_SIZES[character.size].baseFeet / voxelSize[0];
  const centerOf = (tile: Vector3Tuple, width: number): Vector3Tuple => [
    (tile[0] + width / 2) * voxelSize[0],
    (tile[1] + width / 2) * voxelSize[1],
    tile[2] * voxelSize[2],
  ];
  const steps: PlanStep[] = [];
  let position = character.position;
  for (const action of character.queue) {
    const isSphere = action.action === "castSphere";
    const start = isSphere ? action.target : position;
    const end = isSphere ? action.edge : action.target;
    const from = centerOf(start, isSphere ? TILE_SIZE_VOXELS : baseVoxels);
    const to = centerOf(end, action.action === "move" ? baseVoxels : TILE_SIZE_VOXELS);
    steps.push({
      kind: action.action,
      from,
      to,
      distanceFeet: Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]),
      lowestZ: Math.min(start[2], end[2]),
    });
    if (action.action === "move") {
      position = action.target;
    }
  }
  return steps;
}

interface DrawnStep {
  readonly step: PlanStep;
  readonly group: THREE.Group;
  readonly label: HTMLElement;
  /** Where the label goes, in feet. */
  readonly labelPosition: THREE.Vector3;
}

/** Draws every queued action as a translucent marker with its distance. */
export class PlanLayer {
  private readonly lineGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  private readonly arrowGeometry = new THREE.ConeGeometry(0.5, 1, 16);
  private readonly sphereGeometry = new THREE.SphereGeometry(1, 48, 24);
  // Lines are drawn over the terrain, because they are straight and may pass through it.
  private readonly moveMaterial = createMarkerMaterial("#d0d0d8", 0.65, false);
  private readonly attackMaterial = createMarkerMaterial("#ff3030", 0.65, false);
  private readonly sphereMaterial = createMarkerMaterial("#4090ff", 0.35, true);
  private drawn: DrawnStep[] = [];
  private shownPlans = "";

  constructor(
    private readonly scene: THREE.Scene,
    private readonly labels: HTMLElement,
    private readonly voxelSize: Vector3Tuple,
  ) {}

  setState(state: GameState): void {
    const steps = knownCharacters(state).flatMap((character) => planSteps(character, this.voxelSize));
    const plans = JSON.stringify(steps);
    if (plans === this.shownPlans) {
      return;
    }
    this.shownPlans = plans;
    for (const { group, label } of this.drawn) {
      this.scene.remove(group);
      label.remove();
    }
    this.drawn = steps.map((step) => this.draw(step));
  }

  /** Must be called before drawing each frame. */
  update(camera: THREE.PerspectiveCamera, level: number, viewWidth: number, viewHeight: number): void {
    for (const { step, group, label, labelPosition } of this.drawn) {
      group.visible = step.lowestZ <= level + 1;
      const onScreen = labelPosition.clone().project(camera);
      label.hidden = !group.visible || onScreen.z > 1 || Math.abs(onScreen.x) > 1 || Math.abs(onScreen.y) > 1;
      const x = ((onScreen.x + 1) / 2) * viewWidth;
      const y = ((1 - onScreen.y) / 2) * viewHeight;
      label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  private draw(step: PlanStep): DrawnStep {
    const group = new THREE.Group();
    const from = new THREE.Vector3(...step.from);
    const to = new THREE.Vector3(...step.to);
    const labelPosition = from.clone().lerp(to, 0.5);
    labelPosition.z += LINE_HEIGHT_FT;
    if (step.kind === "castSphere") {
      const sphere = new THREE.Mesh(this.sphereGeometry, this.sphereMaterial);
      sphere.position.copy(from);
      sphere.scale.setScalar(step.distanceFeet);
      group.add(sphere);
      labelPosition.copy(from);
      labelPosition.z += step.distanceFeet;
    } else {
      this.drawLine(group, from, to, step.kind === "move");
    }
    this.scene.add(group);

    const label = document.createElement("div");
    label.className = `plan-label ${step.kind}`;
    const distance = `${Math.round(step.distanceFeet)} ft`;
    label.textContent = step.kind === "castSphere" ? `${distance} radius` : distance;
    label.hidden = true;
    this.labels.append(label);
    return { step, group, label, labelPosition };
  }

  private drawLine(group: THREE.Group, from: THREE.Vector3, to: THREE.Vector3, hasArrow: boolean): void {
    const along = to.clone().sub(from);
    const length = along.length();
    if (length === 0) {
      return;
    }
    const direction = along.normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const material = hasArrow ? this.moveMaterial : this.attackMaterial;
    const arrowLength = hasArrow ? Math.min(ARROW_LENGTH_FT, length) : 0;
    const addPart = (geometry: THREE.BufferGeometry, start: number, partLength: number, width: number) => {
      const part = new THREE.Mesh(geometry, material);
      part.position.copy(from).addScaledVector(direction, start + partLength / 2);
      part.position.z += LINE_HEIGHT_FT;
      part.quaternion.copy(turn);
      part.scale.set(width, partLength, width);
      part.renderOrder = 2;
      group.add(part);
    };
    if (length > arrowLength) {
      addPart(this.lineGeometry, 0, length - arrowLength, LINE_WIDTH_FT);
    }
    if (hasArrow) {
      addPart(this.arrowGeometry, length - arrowLength, arrowLength, ARROW_WIDTH_FT);
    }
  }
}

function createMarkerMaterial(color: string, opacity: number, depthTest: boolean): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest });
  writeScreenColors(material);
  return material;
}
