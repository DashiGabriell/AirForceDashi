import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@afd/shared-types": path.resolve(__dirname, "../../packages/shared-types/src"),
      "@afd/game-core": path.resolve(__dirname, "../../packages/game-core/src"),
      "@afd/net-protocol": path.resolve(__dirname, "../../packages/net-protocol/src"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
