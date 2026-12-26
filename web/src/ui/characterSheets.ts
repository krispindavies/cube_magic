import {
  CHARACTER_SIZES,
  colorOf,
  currentUser,
  imageUrl,
  knownCharacters,
  type CharacterSize,
  type GameRequest,
  type GameState,
  type KnownCharacter,
} from "../gameState";
import { createButton, createElement } from "./dom";

export interface SheetActions {
  readonly send: (request: GameRequest) => void;
  readonly chooseImage: (characterId: number, file: File) => void;
  /** Lets the user click the map to place the character. */
  readonly startPlacing: (character: KnownCharacter) => void;
}

/** The side panel tab with a sheet for each character the user controls. */
export class CharacterSheets {
  readonly element = createElement("div", { className: "sheets" });
  private readonly list = createElement("div");
  private readonly sheets = new Map<number, Sheet>();

  constructor(private readonly actions: SheetActions) {
    const name = createElement("input", { required: true, maxLength: 40, placeholder: "Name", ariaLabel: "New character's name" });
    const size = createSizeSelect("medium");
    const form = createElement(
      "form",
      { className: "new-character" },
      name,
      size,
      createElement("button", { type: "submit" }, "Add character"),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      actions.send({ type: "createCharacter", name: name.value, size: size.value as CharacterSize });
      name.value = "";
    });
    this.element.append(form, this.list);
  }

  setState(state: GameState): void {
    const controlled = knownCharacters(state).filter((character) => character.canControl);
    const ids = new Set(controlled.map((character) => character.id));
    for (const [id, sheet] of this.sheets) {
      if (!ids.has(id)) {
        sheet.element.remove();
        this.sheets.delete(id);
      }
    }
    // Sheets are kept and updated, because replacing them would interrupt anyone typing in one.
    for (const character of controlled) {
      let sheet = this.sheets.get(character.id);
      if (sheet === undefined) {
        sheet = new Sheet(character, this.actions);
        this.sheets.set(character.id, sheet);
        this.list.append(sheet.element);
      }
      sheet.update(character, state);
    }
  }

  /** Scrolls to a character's sheet. The tab must be open. */
  reveal(characterId: number): void {
    this.sheets.get(characterId)?.element.scrollIntoView({ block: "nearest" });
  }
}

class Sheet {
  readonly element = createElement("article", { className: "sheet" });
  private readonly picture = createElement("img", { alt: "" });
  private readonly name = createElement("input", { required: true, maxLength: 40, ariaLabel: "Name" });
  private readonly size: HTMLSelectElement;
  private readonly owner = createElement("div", { className: "note" });
  private readonly place: HTMLButtonElement;
  private readonly visible = createElement("input", { type: "checkbox" });
  private readonly visibleLabel = createElement("label", {}, this.visible, " Revealed to players");

  constructor(
    private character: KnownCharacter,
    actions: SheetActions,
  ) {
    this.size = createSizeSelect(character.size);
    const sendUpdate = () => {
      if (this.name.reportValidity()) {
        actions.send({
          type: "updateCharacter",
          character: character.id,
          name: this.name.value,
          size: this.size.value as CharacterSize,
        });
      }
    };
    this.name.addEventListener("change", sendUpdate);
    this.size.addEventListener("change", sendUpdate);
    this.visible.addEventListener("change", () =>
      actions.send({ type: "setVisible", character: character.id, visible: this.visible.checked }),
    );
    this.place = createButton("", () => {
      if (this.character.position === null) {
        actions.startPlacing(this.character);
      } else {
        actions.send({ type: "removeCharacter", character: character.id });
      }
    });

    const file = createElement("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
    file.addEventListener("change", () => {
      const chosen = file.files?.[0];
      if (chosen !== undefined) {
        actions.chooseImage(character.id, chosen);
      }
      file.value = "";
    });
    const imageLabel = createElement("label", { className: "image-choice" }, this.picture, "Choose image", file);
    this.element.dataset.character = String(character.id);
    this.element.append(
      imageLabel,
      createElement("div", { className: "fields" }, this.name, this.size, this.owner, this.visibleLabel, this.place),
    );
  }

  update(character: KnownCharacter, state: GameState): void {
    this.character = character;
    if (document.activeElement !== this.name) {
      this.name.value = character.name;
    }
    this.size.value = character.size;
    const url = imageUrl(character);
    this.picture.hidden = url === null;
    if (url !== null && this.picture.getAttribute("src") !== url) {
      this.picture.src = url;
    }
    const owner = state.users.find((user) => user.id === character.owner);
    this.owner.textContent = `Owned by ${owner?.name ?? "nobody"}`;
    this.element.style.setProperty("--owner-color", colorOf(state, character.owner));
    this.visible.checked = character.visible;
    // Players' own characters are always visible to them.
    this.visibleLabel.hidden = currentUser(state).role !== "gameMaster" || owner?.role !== "gameMaster";
    this.place.textContent = character.position === null ? "Place on map" : "Remove from map";
  }
}

function createSizeSelect(value: CharacterSize): HTMLSelectElement {
  const options = Object.entries(CHARACTER_SIZES).map(([size, { label, baseFeet, heightFeet }]) =>
    createElement("option", { value: size }, `${label} (${baseFeet} ft base, ${heightFeet} ft tall)`),
  );
  const select = createElement("select", { ariaLabel: "Size" }, ...options);
  select.value = value;
  return select;
}
