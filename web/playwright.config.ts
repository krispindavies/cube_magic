import { defineConfig } from "@playwright/test";

/** The browser tests expect the underground map one port higher. */
const PORT = 18080;

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: ["surface", "underground"].map((map, index) => ({
    command: `../build/cube_magic_server --port ${PORT + index} --map ${map} --web-root dist`,
    url: `http://127.0.0.1:${PORT + index}/`,
    reuseExistingServer: false,
  })),
});
