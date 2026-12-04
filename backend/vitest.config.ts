import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Isolate the SQLite layer and pin the network so config has no side effects.
    env: {
      DATABASE_PATH: ":memory:",
      NETWORK: "testnet",
      // Throwaway test-only key (not a secret): 32 bytes of 0x01 for AES-256-GCM.
      ACCOUNT_ENC_KEY: "0101010101010101010101010101010101010101010101010101010101010101",
    },
  },
});
