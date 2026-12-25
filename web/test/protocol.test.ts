import { describe, expect, it } from "vitest";

import { decodeMessage } from "../src/protocol";

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

// test/protocol_test.cpp checks that the backend produces these same bytes.
const REGION_INFO = [
  1, 2, 16, 0, 240, 0, 240, 0, 60, 0, 33, 0,
  0, 0, 0xa0, 0x40, 0, 0, 0xa0, 0x40, 0, 0, 0x20, 0x40,
  0x84, 3, 0, 0,
];

describe("decodeMessage", () => {
  it("decodes region info", () => {
    expect(decodeMessage(bytes(...REGION_INFO))).toEqual({
      kind: "regionInfo",
      chunkEdge: 16,
      size: [240, 240, 60],
      startingLevel: 33,
      voxelSize: [5, 5, 2.5],
      chunkCount: 900,
    });
  });

  it("decodes a chunk", () => {
    const message = bytes(2, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 1, 0, 0xfd, 0x0f, 0, 0);
    expect(decodeMessage(message)).toEqual({
      kind: "chunk",
      position: [1, 0, 0],
      runs: new Uint16Array([1, 0, 2, 1, 4093, 0]),
    });
  });

  it("rejects a different protocol version", () => {
    expect(() => decodeMessage(bytes(1, 1, ...REGION_INFO.slice(2)))).toThrow("protocol version 1");
  });

  it("rejects malformed messages", () => {
    expect(() => decodeMessage(bytes())).toThrow("empty");
    expect(() => decodeMessage(bytes(9))).toThrow("Unknown message type 9");
    expect(() => decodeMessage(bytes(...REGION_INFO.slice(0, -1)))).toThrow("wrong length");
    expect(() => decodeMessage(bytes(2, 0, 0, 0, 0, 0, 0, 0, 1))).toThrow("wrong length");
  });
});
