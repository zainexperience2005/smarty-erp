import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/server-only-stub.ts"),
    },
  },
  // Generous limits: the test database may be remote (Neon), where every query is a network round trip.
  test: { environment: "node", testTimeout: 300_000, hookTimeout: 120_000, fileParallelism: false },
});
