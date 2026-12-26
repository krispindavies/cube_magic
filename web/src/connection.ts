import type { GameMessage, GameRequest } from "./gameState";

const IMAGE_UPLOAD_TYPE = 3;
const IMAGE_UPLOAD_HEADER_BYTES = 6;

export interface ConnectionHandlers {
  /** Receives binary messages, which describe the region. */
  readonly onRegionMessage: (message: ArrayBuffer) => void;
  readonly onGameMessage: (message: GameMessage) => void;
  readonly onClose: () => void;
}

/** The WebSocket connection to the backend. */
export class Connection {
  private readonly socket: WebSocket;

  constructor(handlers: ConnectionHandlers) {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    this.socket = new WebSocket(`${scheme}://${location.host}/ws`);
    this.socket.binaryType = "arraybuffer";
    this.socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      if (typeof event.data === "string") {
        handlers.onGameMessage(JSON.parse(event.data) as GameMessage);
      } else {
        handlers.onRegionMessage(event.data);
      }
    };
    this.socket.onclose = handlers.onClose;
  }

  send(request: GameRequest): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(request));
    }
  }

  uploadImage(characterId: number, image: ArrayBuffer): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(encodeImageUpload(characterId, image));
    }
  }

  close(): void {
    this.socket.close();
  }
}

/** The format is described in include/cube_magic/game_messages.hpp. */
export function encodeImageUpload(characterId: number, image: ArrayBuffer): ArrayBuffer {
  const message = new ArrayBuffer(IMAGE_UPLOAD_HEADER_BYTES + image.byteLength);
  const view = new DataView(message);
  view.setUint8(0, IMAGE_UPLOAD_TYPE);
  view.setUint32(2, characterId, true);
  new Uint8Array(message, IMAGE_UPLOAD_HEADER_BYTES).set(new Uint8Array(image));
  return message;
}
