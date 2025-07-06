/** Global setup for integration tests */

import type { App } from "../../../app.js";
import { cleanupIntegrationTest, setupIntegrationTest } from "./test-setup.js";

// グローバル状態
let globalTestApp: App | null = null;
let globalDeleteTables: () => Promise<void> = () => Promise.resolve();
let setupPromise: Promise<void> | null = null;

export async function getTestEnvironment() {
  if (!setupPromise) {
    setupPromise = (async () => {
      console.log("🌟 Initializing global test environment...");

      const setup = await setupIntegrationTest();
      globalTestApp = setup.testApp;
      globalDeleteTables = setup.deleteTables;
    })();
  }

  await setupPromise;

  if (!globalTestApp) {
    throw new Error("Test app not initialized");
  }

  return {
    testApp: globalTestApp,
    deleteTables: globalDeleteTables,
  };
}

export async function cleanupTestEnvironment() {
  if (globalTestApp && globalDeleteTables.length > 0) {
    await cleanupIntegrationTest(globalDeleteTables);
    globalTestApp = null;
    globalDeleteTables = () => Promise.resolve();
    setupPromise = null;
    console.log("🧹 Global test environment cleaned up");
  }
}
