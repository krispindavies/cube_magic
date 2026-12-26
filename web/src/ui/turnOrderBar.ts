import { colorOf, currentUser, imageUrl, type Character, type GameRequest, type GameState } from "../gameState";
import { createButton, createElement, createIcon, findElement } from "./dom";
import { GHOST } from "./icons";

const DRAG_THRESHOLD_PX = 6;

/**
 * The thumbnails at the top of the screen, in turn order, with an arrow under the character whose
 * turn it is. The game master can drag them to change the order.
 */
export class TurnOrderBar {
  private readonly element = findElement("turn-order");
  private readonly list = createElement("div", { className: "thumbnails" });
  private readonly controls: HTMLElement;
  private state: GameState | null = null;
  private isDragging = false;

  constructor(
    private readonly send: (request: GameRequest) => void,
    private readonly onChoose: (characterId: number) => void,
  ) {
    const back = createButton("◀", () => send({ type: "advanceTurn", forward: false }));
    back.title = back.ariaLabel = "Previous turn";
    const forward = createButton("▶", () => send({ type: "advanceTurn", forward: true }));
    forward.title = forward.ariaLabel = "Next turn";
    this.controls = createElement("div", { className: "turn-controls" }, back, forward);
    this.element.append(this.list, this.controls);
  }

  setState(state: GameState): void {
    this.state = state;
    // Rebuilding the list would interrupt a drag. It is rebuilt when the drag ends.
    if (!this.isDragging) {
      this.rebuild();
    }
  }

  private rebuild(): void {
    const { state } = this;
    if (state === null) {
      return;
    }
    const isGameMaster = currentUser(state).role === "gameMaster";
    const characters = new Map(state.characters.map((character) => [character.id, character]));
    this.element.hidden = state.turnOrder.length === 0;
    this.controls.hidden = !isGameMaster;
    this.list.replaceChildren(
      ...state.turnOrder.map((id) => {
        const character = characters.get(id) ?? { id, known: false };
        const thumbnail = createThumbnail(state, character);
        thumbnail.addEventListener("click", () => this.onChoose(id));
        if (isGameMaster) {
          this.makeDraggable(thumbnail, id);
        }
        return thumbnail;
      }),
    );
  }

  private makeDraggable(thumbnail: HTMLElement, characterId: number): void {
    thumbnail.addEventListener("pointerdown", (down) => {
      if (down.button !== 0) {
        return;
      }
      const startIndex = [...this.list.children].indexOf(thumbnail);
      const onMove = (move: PointerEvent) => {
        if (!this.isDragging && Math.abs(move.clientX - down.clientX) < DRAG_THRESHOLD_PX) {
          return;
        }
        if (!this.isDragging) {
          this.isDragging = true;
          thumbnail.setPointerCapture(down.pointerId);
          thumbnail.classList.add("dragging");
        }
        const others = [...this.list.children].filter((child) => child !== thumbnail);
        const centers = others.map((child) => {
          const bounds = child.getBoundingClientRect();
          return bounds.left + bounds.width / 2;
        });
        this.list.insertBefore(thumbnail, others[dropIndex(centers, move.clientX)] ?? null);
      };
      const finish = (event: PointerEvent) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        if (!this.isDragging) {
          return;
        }
        this.isDragging = false;
        const index = [...this.list.children].indexOf(thumbnail);
        // The browser reports a click after the drag, which must not move the view.
        thumbnail.addEventListener("click", (click) => click.stopImmediatePropagation(), { capture: true, once: true });
        thumbnail.classList.remove("dragging");
        if (event.type === "pointerup" && index !== startIndex) {
          this.send({ type: "moveInTurnOrder", character: characterId, index });
        } else {
          setTimeout(() => this.rebuild());
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    });
  }
}

/** Where to insert a dragged item, given the centers of the other items from left to right. */
export function dropIndex(centers: readonly number[], x: number): number {
  const index = centers.findIndex((center) => x < center);
  return index === -1 ? centers.length : index;
}

function createThumbnail(state: GameState, character: Character): HTMLElement {
  const picture = createElement("span", { className: "picture" });
  const thumbnail = createElement("button", { type: "button", className: "thumbnail" }, picture);
  thumbnail.dataset.character = String(character.id);
  if (character.known) {
    thumbnail.title = character.name;
    thumbnail.style.setProperty("--owner-color", colorOf(state, character.owner));
    thumbnail.classList.toggle("concealed", !character.visible);
    const url = imageUrl(character);
    picture.append(
      url === null
        ? character.name.slice(0, 2)
        : createElement("img", { src: url, alt: character.name, draggable: false }),
    );
  } else {
    thumbnail.title = "Not revealed yet";
    thumbnail.classList.add("unknown");
    picture.append(createIcon(GHOST));
  }
  if (character.id === state.currentTurn) {
    thumbnail.classList.add("current");
    thumbnail.ariaCurrent = "true";
  }
  return thumbnail;
}
