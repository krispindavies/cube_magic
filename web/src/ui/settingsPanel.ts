import { currentUser, type GameRequest, type GameState } from "../gameState";
import type { QualityMode } from "../quality";
import { ColorPicker } from "./colorPicker";
import { createElement } from "./dom";

/** The side panel tab with the user's own settings. */
export class SettingsPanel {
  readonly element: HTMLElement;
  private readonly colorPicker: ColorPicker;

  constructor(
    send: (request: GameRequest) => void,
    qualityMode: QualityMode,
    onQualityChange: (mode: QualityMode) => void,
  ) {
    this.colorPicker = new ColorPicker((color) => send({ type: "setColor", color }));
    const quality = createElement(
      "select",
      { id: "quality" },
      createElement("option", { value: "auto" }, "Automatic (lower it if the view is slow)"),
      createElement("option", { value: "high" }, "Always high"),
    );
    quality.value = qualityMode;
    quality.addEventListener("change", () => onQualityChange(quality.value as QualityMode));
    this.element = createElement(
      "div",
      { className: "settings" },
      createElement("span", {}, "Your color"),
      this.colorPicker.element,
      createElement("label", { htmlFor: quality.id }, "Drawing quality"),
      quality,
    );
  }

  setState(state: GameState): void {
    const you = currentUser(state);
    this.colorPicker.update(
      you.color,
      state.users.filter((user) => user.id !== you.id),
    );
  }
}
