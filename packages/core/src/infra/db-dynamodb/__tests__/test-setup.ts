import { createAllTables } from "./test-config.js";

export async function setup() {
  console.log("🚀 Starting DynamoDB test setup...");
  await createAllTables();
  console.log("✨ DynamoDB test setup complete!");
}

export async function teardown() {
  console.log("🧹 DynamoDB test teardown complete!");
}
