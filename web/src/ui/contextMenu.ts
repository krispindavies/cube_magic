import { createButton, createElement, findElement } from "./dom";

export interface MenuItem {
  readonly label: string;
  readonly run: () => void;
}

/** The menu opened by right clicking the map. */
export class ContextMenu {
  private readonly element = findElement("context-menu");

  constructor() {
    window.addEventListener("pointerdown", (event) => {
      if (!(event.target instanceof Node && this.element.contains(event.target))) {
        this.close();
      }
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape") {
        this.close();
      }
    });
    this.element.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  open(x: number, y: number, title: string, items: readonly MenuItem[]): void {
    this.element.replaceChildren(
      createElement("div", { className: "menu-title" }, title),
      ...items.map((item) =>
        createButton(item.label, () => {
          this.close();
          item.run();
        }),
      ),
    );
    this.element.hidden = false;
    // Keep the whole menu on the screen.
    const { width, height } = this.element.getBoundingClientRect();
    this.element.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width))}px`;
    this.element.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height))}px`;
  }

  close(): void {
    this.element.hidden = true;
  }
}
