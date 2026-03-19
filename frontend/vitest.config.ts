import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
      "@v1": path.resolve(process.cwd(), "src/app/api/v1"),
    },
  },
  test: {
    environment: "jsdom",
    exclude: ["e2e/**", "**/node_modules/**", "**/.next/**"],
    testTimeout: 30000,
    pool: "threads",
  },
});
