import { createElement, createIcon, findElement } from "./dom";

const MIN_WIDTH_PX = 260;
const MAX_WIDTH_FRACTION = 0.9;

export interface PanelTab {
  readonly title: string;
  readonly icon: string;
  readonly content: HTMLElement;
}

/** The buttons on the right of the screen, and the panel they open. */
export class SidePanel {
  private readonly element = findElement("side-panel");
  private readonly title = createElement("h2");
  private readonly body = createElement("div", { className: "panel-body" });
  private readonly buttons: HTMLButtonElement[];
  private openTab: PanelTab | null = null;

  constructor(private readonly tabs: readonly PanelTab[]) {
    this.buttons = tabs.map((tab) => {
      const button = createElement("button", { type: "button", title: tab.title, ariaLabel: tab.title });
      button.append(createIcon(tab.icon));
      button.addEventListener("click", () => this.show(this.openTab === tab ? null : tab));
      return button;
    });
    const handle = createElement("div", { className: "resize-handle", title: "Drag to resize" });
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", (event) => {
      if (handle.hasPointerCapture(event.pointerId)) {
        const width = Math.min(window.innerWidth * MAX_WIDTH_FRACTION, window.innerWidth - event.clientX);
        this.element.style.setProperty("--panel-width", `${Math.max(MIN_WIDTH_PX, width)}px`);
      }
    });
    const panel = createElement("section", { className: "panel" }, handle, this.title, this.body);
    this.element.append(createElement("nav", { className: "panel-buttons" }, ...this.buttons), panel);
    this.show(null);
  }

  /** Opens a tab, or closes the panel. */
  show(tab: PanelTab | null): void {
    this.openTab = tab;
    this.element.classList.toggle("open", tab !== null);
    this.tabs.forEach((other, index) => {
      this.buttons[index]!.ariaPressed = String(other === tab);
    });
    if (tab !== null) {
      this.title.textContent = tab.title;
      this.body.replaceChildren(tab.content);
    }
  }
}
