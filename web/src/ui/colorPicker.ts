import { USER_COLORS, type User } from "../gameState";
import { createElement } from "./dom";

/** A row of color swatches. Colors that belong to other users cannot be chosen. */
export class ColorPicker {
  readonly element = createElement("div", { className: "color-picker" });
  private readonly swatches: HTMLButtonElement[];
  private selected = 0;

  constructor(onChoose: (color: number) => void) {
    this.swatches = USER_COLORS.map(({ name, hex }, index) => {
      const swatch = createElement("button", { type: "button", title: name, ariaLabel: name });
      swatch.style.backgroundColor = hex;
      swatch.addEventListener("click", () => onChoose(index));
      return swatch;
    });
    this.element.role = "group";
    this.element.ariaLabel = "Color";
    this.element.append(...this.swatches);
  }

  get value(): number {
    return this.selected;
  }

  update(selected: number, otherUsers: readonly User[]): void {
    this.selected = selected;
    const taken = new Map(otherUsers.map((user) => [user.color, user.name]));
    this.swatches.forEach((swatch, index) => {
      const owner = taken.get(index);
      const name = USER_COLORS[index]!.name;
      swatch.disabled = owner !== undefined;
      swatch.title = owner === undefined ? name : `${name} (${owner})`;
      swatch.ariaPressed = String(index === selected);
    });
  }
}

/** The first color that nobody has. */
export function firstFreeColor(users: readonly User[]): number {
  const taken = new Set(users.map((user) => user.color));
  return Math.max(0, USER_COLORS.findIndex((_, index) => !taken.has(index)));
}
