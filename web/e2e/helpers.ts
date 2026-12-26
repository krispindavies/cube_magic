import { expect, type Page } from "@playwright/test";

/** Collects page errors, which tests should check are empty. */
export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  return problems;
}

/** Joins the game and waits for the region to load. */
export async function join(page: Page, name: string, role: "player" | "gameMaster"): Promise<void> {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Join as").selectOption(role);
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.locator("#join")).toBeHidden();
  await expect(page.locator("body")).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
}
