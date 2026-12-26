import { expect, test, type Page } from "@playwright/test";

import { collectProblems, join } from "./helpers";

async function lookingAt(page: Page): Promise<string> {
  const stats = (await page.locator("#stats").textContent()) ?? "";
  return /Looking at (.*) ft/.exec(stats)?.[1] ?? "";
}

test("loads the whole region and pans with the keyboard", async ({ page }, testInfo) => {
  const problems = collectProblems(page);
  await page.goto("/");
  await join(page, "Pat", "player");
  await expect(page.locator("#stats")).toContainText(/[1-9][\d,]{4,} triangles/, { timeout: 30_000 });
  await page.screenshot({ path: testInfo.outputPath("region.png") });

  expect(await lookingAt(page)).toBe("600, 600");
  await page.keyboard.down("KeyD");
  await expect.poll(() => lookingAt(page), { timeout: 30_000 }).not.toBe("600, 600");
  await page.keyboard.up("KeyD");
  expect(problems).toEqual([]);
});

test("reports a lost connection", async ({ page }) => {
  await page.routeWebSocket("/ws", (socket) => socket.close());
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("Connection to the host was lost", { timeout: 30_000 });
});

test("reports lost graphics", async ({ page }) => {
  await page.goto("/?renderer=webgl");
  await expect(page.locator("body")).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
  await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  await expect(page.locator("#status")).toContainText("The browser stopped the 3D view", { timeout: 30_000 });
});

test("remembers the chosen quality", async ({ page }) => {
  await page.goto("/");
  await join(page, "Pat", "player");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Drawing quality").selectOption("high");
  const highest = "Quality high: edge smoothing on, 100% resolution";
  await expect(page.locator("#stats")).toContainText(highest);
  await page.reload();
  await expect(page.locator("#stats")).toContainText(highest, { timeout: 30_000 });
});

test("moves between underground levels", async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto("http://127.0.0.1:18081/");
  await join(page, "Pat", "player");
  const stats = page.locator("#stats");
  await expect(stats).toContainText("Level 34", { timeout: 30_000 });
  await page.keyboard.press("r");
  await expect(stats).toContainText("Level 35", { timeout: 30_000 });
  await page.keyboard.press("PageDown");
  await page.keyboard.press("f");
  await expect(stats).toContainText("Level 33", { timeout: 30_000 });
  expect(problems).toEqual([]);
});

test("loads when the browser never answers about WebGPU", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", { value: { requestAdapter: () => new Promise(() => {}) } });
  });
  await page.goto("/");
  await join(page, "Pat", "player");
  await expect(page.locator("#stats")).toContainText("WebGL 2", { timeout: 30_000 });
});
