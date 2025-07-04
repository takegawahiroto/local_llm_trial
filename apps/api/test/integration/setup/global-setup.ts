/** Global setup for integration tests */

import dotenv from "dotenv";
import { type App } from "../../../src/app.js";
import { cleanupIntegrationTest, setupIntegrationTest } from "./test-setup.js";

// グローバル状態
let globalTestApp: App | null = null;
let globalDeleteTables: (() => Promise<void>)[] = [];
let setupPromise: Promise<void> | null = null;

export async function getTestEnvironment(): Promise<{
  testApp: App;
  deleteTables: (() => Promise<void>)[];
}> {
  if (!setupPromise) {
    setupPromise = (async () => {
      console.log("🌟 Initializing global test environment...");
      dotenv.config({ path: ".env.local" });
      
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
    globalDeleteTables = [];
    setupPromise = null;
    console.log("🧹 Global test environment cleaned up");
  }
}