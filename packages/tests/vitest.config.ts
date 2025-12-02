import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // CI環境では長めのタイムアウトを設定
    testTimeout: process.env.CI ? 30000 : 10000,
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
