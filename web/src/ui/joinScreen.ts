import type { GameRequest, Lobby, Role, User } from "../gameState";
import { ColorPicker, firstFreeColor } from "./colorPicker";
import { createElement, findElement } from "./dom";

const NAME_KEY = "cubeMagic.name";
const ROLE_KEY = "cubeMagic.role";

/** Asks who the user is before they enter the game. */
export class JoinScreen {
  private readonly element = findElement("join");
  private readonly nameInput = createElement("input", {
    id: "join-name",
    maxLength: 40,
    required: true,
    autocomplete: "off",
    value: localStorage.getItem(NAME_KEY) ?? "",
  });
  private readonly roleSelect = createElement(
    "select",
    { id: "join-role" },
    createElement("option", { value: "player" }, "Player"),
    createElement("option", { value: "gameMaster" }, "Game master"),
  );
  private readonly colorPicker = new ColorPicker((color) => {
    this.chosenColor = color;
    this.updateColors();
  });
  private readonly note = createElement("p", { className: "note" });
  private readonly error = createElement("p", { className: "error", role: "alert" });
  private readonly submit = createElement("button", { type: "submit", disabled: true }, "Join");
  private users: readonly User[] = [];
  private chosenColor: number | null = null;

  constructor(send: (request: GameRequest) => void) {
    this.roleSelect.value = localStorage.getItem(ROLE_KEY) === "gameMaster" ? "gameMaster" : "player";
    const form = createElement(
      "form",
      {},
      createElement("h1", {}, "Cube Magic"),
      createElement("label", { htmlFor: this.nameInput.id }, "Your name"),
      this.nameInput,
      createElement("label", { htmlFor: this.roleSelect.id }, "Join as"),
      this.roleSelect,
      createElement("span", {}, "Your color"),
      this.colorPicker.element,
      this.note,
      this.error,
      this.submit,
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.error.textContent = "";
      localStorage.setItem(NAME_KEY, this.nameInput.value);
      localStorage.setItem(ROLE_KEY, this.role);
      send({ type: "join", name: this.nameInput.value, role: this.role, color: this.colorPicker.value });
    });
    this.nameInput.addEventListener("input", () => this.updateColors());
    this.roleSelect.addEventListener("change", () => this.updateColors());
    this.element.append(form);
    this.nameInput.focus();
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  setLobby(lobby: Lobby): void {
    this.users = lobby.users;
    this.submit.disabled = false;
    this.updateColors();
  }

  showError(message: string): void {
    this.error.textContent = message;
  }

  close(): void {
    this.element.hidden = true;
  }

  private get role(): Role {
    return this.roleSelect.value as Role;
  }

  private updateColors(): void {
    const returning = findReturningUser(this.users, this.nameInput.value, this.role);
    const others = this.users.filter((user) => user !== returning);
    const isFree = (color: number) => !others.some((user) => user.color === color);
    if (returning !== undefined) {
      this.colorPicker.update(returning.color, others);
      this.note.textContent = "Welcome back. You will get your characters and color back.";
      return;
    }
    const chosen = this.chosenColor;
    this.colorPicker.update(chosen !== null && isFree(chosen) ? chosen : firstFreeColor(this.users), others);
    this.note.textContent = "";
  }
}

/** Finds the disconnected user that someone would continue as, following the backend's rules. */
export function findReturningUser(users: readonly User[], name: string, role: Role): User | undefined {
  return users.find(
    (user) => !user.connected && user.role === role && (role === "gameMaster" || user.name === name.trim()),
  );
}
