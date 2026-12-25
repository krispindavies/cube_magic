import { defineConfig } from "vitest/config";

export default defineConfig({
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  server: {
    // "npm run dev" serves the client itself and passes game traffic to a running backend.
    proxy: { "/ws": { target: "ws://127.0.0.1:8080", ws: true } },
  },
  test: { include: ["test/**/*.test.ts"] },
});
