import { describe, expect, it } from "vitest";

import { canUseWebGpu } from "../src/webGpuSupport";

describe("canUseWebGpu", () => {
  it("needs an adapter", async () => {
    expect(await canUseWebGpu({ requestAdapter: async () => ({}) })).toBe(true);
    expect(await canUseWebGpu({ requestAdapter: async () => null })).toBe(false);
    expect(await canUseWebGpu({ requestAdapter: () => Promise.reject(new Error("no")) })).toBe(false);
    expect(await canUseWebGpu(undefined)).toBe(false);
  });

  it("gives up if the browser never answers", async () => {
    expect(await canUseWebGpu({ requestAdapter: () => new Promise(() => {}) }, 10)).toBe(false);
  });
});
