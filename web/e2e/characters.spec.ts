import { expect, test, type Page } from "@playwright/test";

import { collectProblems, join } from "./helpers";

/** A valid 1 x 1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const thumbnails = (page: Page) => page.locator("#turn-order .thumbnail");
const thumbnailNames = (page: Page) =>
  thumbnails(page).evaluateAll((elements) => elements.map((element) => (element as HTMLElement).title));
const names = (page: Page) => page.locator(".character-name:visible");

async function addCharacter(page: Page, name: string, x: number, y: number): Promise<void> {
  await page.getByLabel("New character's name").fill(name);
  await page.getByRole("button", { name: "Add character" }).click();
  await page.locator(".sheet").last().getByRole("button", { name: "Place on map" }).click();
  await page.locator("#view").click({ position: { x, y } });
}

test("a game master and a player share characters and the turn order", async ({ browser }) => {
  // Small windows, because two pages drawing without a GPU are slow.
  const viewport = { width: 900, height: 500 };
  const master = await (await browser.newContext({ viewport })).newPage();
  const player = await (await browser.newContext({ viewport })).newPage();
  const problems = [collectProblems(master), collectProblems(player)];
  await Promise.all([master.goto("/"), player.goto("/")]);
  await join(master, "Morgan", "gameMaster");
  await join(player, "Alice", "player");

  // A player's character is visible to everyone at once.
  await player.getByRole("button", { name: "Characters" }).click();
  await addCharacter(player, "Aria", 200, 300);
  await expect(names(master)).toHaveText(["Aria"]);
  await player.locator('.sheet input[type="file"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await expect(thumbnails(master).locator("img")).toHaveAttribute("src", /^\/images\/[0-9a-f]{32}$/);

  // The game master's is only a ghost until it is revealed.
  await master.getByRole("button", { name: "Characters" }).click();
  await addCharacter(master, "Dragon", 320, 320);
  await expect(names(master)).toHaveCount(2);
  await expect.poll(() => thumbnailNames(player)).toEqual(["Aria", "Not revealed yet"]);
  await expect(names(player)).toHaveText(["Aria"]);
  await master.locator(".sheet", { hasText: "Owned by Morgan" }).getByLabel("Revealed to players").check();
  await expect(names(player)).toHaveCount(2);
  await expect.poll(() => thumbnailNames(player)).toEqual(["Aria", "Dragon"]);

  // Only the game master can control turns.
  await expect(player.getByRole("button", { name: "Next turn" })).toBeHidden();
  await expect(player.locator(".thumbnail.current")).toHaveAttribute("title", "Aria");
  await master.getByRole("button", { name: "Next turn" }).click();
  await expect(player.locator(".thumbnail.current")).toHaveAttribute("title", "Dragon");
  const [first, second] = [await thumbnails(master).nth(0).boundingBox(), await thumbnails(master).nth(1).boundingBox()];
  await master.mouse.move(second!.x + 20, second!.y + 20);
  await master.mouse.down();
  await master.mouse.move(first!.x + 5, first!.y + 20, { steps: 6 });
  await master.mouse.up();
  await expect.poll(() => thumbnailNames(player)).toEqual(["Dragon", "Aria"]);

  // Rejoining gives the player their character back.
  await player.reload();
  await expect(player.locator("#join")).toContainText("Welcome back");
  await join(player, "Alice", "player");
  await player.getByRole("button", { name: "Characters" }).click();
  await expect(player.locator(".sheet")).toHaveCount(1);

  // Removing keeps the sheet.
  await player.locator(".sheet").getByRole("button", { name: "Remove from map" }).click();
  await expect.poll(() => thumbnailNames(master)).toEqual(["Dragon"]);
  await expect(player.locator(".sheet").getByRole("button", { name: "Place on map" })).toBeVisible();
  expect(problems).toEqual([[], []]);
});

test("the right click menu removes a character", async ({ page }) => {
  await page.goto("/");
  await join(page, "Robin", "player");
  await page.getByRole("button", { name: "Characters" }).click();
  await addCharacter(page, "Brom", 350, 420);
  const label = names(page).filter({ hasText: "Brom" });
  await expect(label).toBeVisible();
  await page.getByRole("button", { name: "Characters" }).click();
  // Zoom in on the character, so that it is large enough to click.
  await page.locator("#turn-order .thumbnail[title=Brom]").click();
  await page.mouse.move(640, 360);
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, -240);
  }
  await expect.poll(async () => {
    const box = await label.boundingBox();
    if (box === null) {
      return "";
    }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height + 12, { button: "right" });
    return page.locator("#context-menu").textContent();
  }, { timeout: 30_000 }).toContain("Remove");
  await page.locator("#context-menu").getByRole("button", { name: "Remove" }).click();
  await expect(label).toHaveCount(0);
});

test("plans are shared, executed, and undone", async ({ browser }) => {
  const viewport = { width: 900, height: 500 };
  const master = await (await browser.newContext({ viewport })).newPage();
  const player = await (await browser.newContext({ viewport })).newPage();
  const problems = [collectProblems(master), collectProblems(player)];
  await Promise.all([master.goto("/"), player.goto("/")]);
  await join(master, "Morgan", "gameMaster");
  await join(player, "Cora", "player");
  await player.getByRole("button", { name: "Characters" }).click();
  await addCharacter(player, "Cleric", 200, 300);
  await expect(names(master).filter({ hasText: "Cleric" })).toBeVisible();
  await player.getByRole("button", { name: "Characters" }).click();

  // Clicking the thumbnail selects the character and centers the view on it.
  const choose = async (page: Page, x: number, y: number, ...labels: string[]) => {
    await page.locator("#view").click({ button: "right", position: { x, y } });
    for (const label of labels) {
      await page.locator("#context-menu").getByRole("button", { name: label }).click();
    }
  };
  const plans = (page: Page) => page.locator(".plan-label");
  await player.locator("#turn-order .thumbnail[title=Cleric]").click();
  await choose(player, 560, 300, "Move");
  await expect(plans(master)).toHaveText([/^\d+ ft$/]);
  await choose(player, 600, 330, "Attack");
  await choose(player, 620, 200, "Cast", "Sphere");
  await player.locator("#view").click({ position: { x: 660, y: 200 } });
  await expect(plans(master)).toHaveText([/ft$/, /ft$/, /ft radius$/]);
  await choose(player, 600, 330, "Undo");
  await expect(plans(master)).toHaveCount(2);
  await choose(player, 600, 330, "Execute");
  await expect(plans(master)).toHaveCount(0);

  // The game master can undo the execution, which brings the plan back.
  await master.locator("#turn-order .thumbnail[title=Cleric]").click();
  await choose(master, 600, 330, "Undo");
  await expect(plans(player)).toHaveCount(2);
  expect(problems).toEqual([[], []]);
});
