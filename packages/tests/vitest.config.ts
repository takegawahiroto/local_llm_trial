import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    browser: {
      instances: [
        {
          browser: "chromium",
          headless: true,
        }
      ]
    }
  },
});
