// Types for the backend's JSON messages, which are encoded in src/game_messages.cpp.

import type { Vector3Tuple } from "./protocol";

export type Role = "player" | "gameMaster";
export type CharacterSize = "small" | "medium" | "large" | "huge" | "gargantuan";

export interface User {
  readonly id: number;
  readonly name: string;
  readonly role: Role;
  /** Index into USER_COLORS. */
  readonly color: number;
  readonly connected: boolean;
}

/** Positions are in voxels. */
export type QueuedAction =
  | { readonly action: "move" | "attack"; readonly target: Vector3Tuple }
  | { readonly action: "castSphere"; readonly target: Vector3Tuple; readonly edge: Vector3Tuple };

/** A character that the players have not seen yet. Never sent to the game master. */
export interface UnknownCharacter {
  readonly id: number;
  readonly known: false;
}

export interface KnownCharacter {
  readonly id: number;
  readonly known: true;
  readonly name: string;
  readonly owner: number;
  readonly size: CharacterSize;
  /** Identifies the image to download, if there is one. */
  readonly image: string | null;
  /** Lowest corner of the base, in voxels. Null if off the map or hidden from this user. */
  readonly position: Vector3Tuple | null;
  /** Whether players can see the character. */
  readonly visible: boolean;
  /** Whether this user controls the character. */
  readonly canControl: boolean;
  /** Intended actions, oldest first. */
  readonly queue: readonly QueuedAction[];
  /** Whether this user has something to undo. */
  readonly canUndo: boolean;
}

export type Character = UnknownCharacter | KnownCharacter;

/** Sent until the user joins. */
export interface Lobby {
  readonly type: "lobby";
  readonly users: readonly User[];
}

export interface GameState {
  readonly type: "state";
  readonly you: number;
  readonly users: readonly User[];
  readonly characters: readonly Character[];
  /** Every character on the map. */
  readonly turnOrder: readonly number[];
  readonly currentTurn: number | null;
}

export interface ErrorMessage {
  readonly type: "error";
  readonly message: string;
}

export type GameMessage = Lobby | GameState | ErrorMessage;

/** Requests to the backend. */
export type GameRequest =
  | { readonly type: "join"; readonly name: string; readonly role: Role; readonly color: number }
  | { readonly type: "setColor"; readonly color: number }
  | { readonly type: "createCharacter"; readonly name: string; readonly size: CharacterSize }
  | { readonly type: "updateCharacter"; readonly character: number; readonly name: string; readonly size: CharacterSize }
  | { readonly type: "placeCharacter"; readonly character: number; readonly position: Vector3Tuple }
  | { readonly type: "removeCharacter"; readonly character: number }
  | ({ readonly type: "queueAction"; readonly character: number } & QueuedAction)
  | { readonly type: "execute" | "undo"; readonly character: number }
  | { readonly type: "setVisible"; readonly character: number; readonly visible: boolean }
  | { readonly type: "moveInTurnOrder"; readonly character: number; readonly index: number }
  | { readonly type: "advanceTurn"; readonly forward: boolean };

export const USER_COLORS: readonly { readonly name: string; readonly hex: string }[] = [
  { name: "Red", hex: "#e03c3c" },
  { name: "Blue", hex: "#3c78e0" },
  { name: "Green", hex: "#35b04a" },
  { name: "Yellow", hex: "#f0d030" },
  { name: "Purple", hex: "#8e44c8" },
  { name: "Orange", hex: "#f08a24" },
  { name: "Cyan", hex: "#30c8d8" },
  { name: "Pink", hex: "#f078b8" },
  { name: "White", hex: "#f4f4f4" },
  { name: "Black", hex: "#26262a" },
  { name: "Brown", hex: "#8a5a34" },
  { name: "Lime", hex: "#a8e040" },
];

export const CHARACTER_SIZES: Readonly<
  Record<CharacterSize, { readonly label: string; readonly baseFeet: number; readonly heightFeet: number }>
> = {
  small: { label: "Small", baseFeet: 5, heightFeet: 4 },
  medium: { label: "Medium", baseFeet: 5, heightFeet: 8 },
  large: { label: "Large", baseFeet: 10, heightFeet: 16 },
  huge: { label: "Huge", baseFeet: 15, heightFeet: 30 },
  gargantuan: { label: "Gargantuan", baseFeet: 20, heightFeet: 50 },
};

export function knownCharacters(state: GameState): KnownCharacter[] {
  return state.characters.filter((character) => character.known);
}

export function currentUser(state: GameState): User {
  const user = state.users.find((other) => other.id === state.you);
  if (user === undefined) {
    throw new Error("The host did not say who this user is");
  }
  return user;
}

export function colorOf(state: GameState, userId: number): string {
  const color = state.users.find((user) => user.id === userId)?.color ?? 0;
  return USER_COLORS[color]?.hex ?? "#808080";
}

export function imageUrl(character: KnownCharacter): string | null {
  return character.image === null ? null : `/images/${character.image}`;
}
