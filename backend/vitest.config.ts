import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Isolate the SQLite layer and pin the network so config has no side effects.
    env: {
      DATABASE_PATH: ":memory:",
      NETWORK: "testnet",
    },
  },
});
