import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./src/infra/db-dynamodb/__tests__/test-setup.ts"],
  },
});
