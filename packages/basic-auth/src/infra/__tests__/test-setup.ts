import { createAllBasicAuthTables } from "./test-config.js";

export async function setup() {
  console.log("🚀 Starting Basic Auth DynamoDB test setup...");
  await createAllBasicAuthTables();
  console.log("✨ Basic Auth DynamoDB test setup complete!");
}

export async function teardown() {
  console.log("🧹 Basic Auth DynamoDB test teardown complete!");
}
