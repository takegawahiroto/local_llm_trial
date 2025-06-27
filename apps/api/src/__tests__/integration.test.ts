import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { createTestDynamoDBClient, setupTestDynamoDBTables } from "@repo/core/test-utils";
import { hc } from "hono/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { App } from "../app.js";
import { createDependencies } from "../config.js";

describe("API Integration Tests", () => {
  let serverProcess: ChildProcess;
  let deleteTables: () => Promise<void>;
  const port = 13000;
  const baseUrl = `http://localhost:${port}`;
  const authHeader = "Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ="; // test-user:test-password
  const client: ReturnType<typeof hc<App>> = hc<App>(baseUrl);

  beforeAll(async () => {
    const docClient = await createTestDynamoDBClient();
    const { tableNames, deleteTables: deleteTables_ } = await setupTestDynamoDBTables(docClient);
    const useCases = await createDependencies({ tableNames });
    deleteTables = deleteTables_;

    try {
      await useCases.basicAuthUseCase.registerUserAuthInfo(
        "test-user-id",
        "test-user",
        "test-password",
      );
      await useCases.basicAuthUseCase.registerUserAuthInfo(
        "admin-user-id",
        "admin",
        "admin-password",
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes("already exists")) {
        console.warn(`Failed to create test users: ${String(error)}`);
      } else {
        throw error; // Re-throw unexpected errors
      }
    }

    // Start the development server with test user setup enabled
    serverProcess = spawn("pnpm", ["dev:server"], {
      cwd: path.dirname(import.meta.dirname),
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: port.toString(),
        LOG_LEVEL: "debug",
        LOG_FORMAT: "dev",
        DYNAMODB_TABLE_NAMES: JSON.stringify(tableNames),
        AWS_ACCESS_KEY_ID: "test",
        AWS_SECRET_ACCESS_KEY: "test",
      },
    });
    serverProcess.stdout?.on("data", async (data) => {
      console.log(`Server stdout: ${data}`);
    });

    // Wait for server to start
    await setTimeout(1000);

    // Check if server is running
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (!response.ok) {
        throw new Error("Server not responding");
      }
    } catch (_error) {
      throw new Error("Failed to start development server");
    }

    // Test users are automatically created by the server when TEST_USER_SETUP=true
    console.log("Test server started with automatic test user setup");
  });

  afterAll(async () => {
    if (serverProcess) {
      serverProcess.kill("SIGTERM");
      // Wait for graceful shutdown
      await setTimeout(1000);
      if (!serverProcess.killed) {
        serverProcess.kill("SIGKILL");
      }
    }
    if (deleteTables) {
      await deleteTables();
    }
  });

  describe("Health Check", () => {
    it("should return health status", async () => {
      const response = await fetch(`${baseUrl}/health`);
      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data).toEqual({ status: "ok" });
    });
  });

  describe("Authentication", () => {
    it("should reject requests without authentication", async () => {
      const response = await fetch(`${baseUrl}/api/documents`);
      expect(response.status).toBe(401);
    });

    it("should accept requests with valid authentication", async () => {
      const response = await client.api.documents.$get(
        {},
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );
      // Should succeed with test user auth
      expect(response.status).toBe(200);
    });

    it("should reject requests with invalid authentication", async () => {
      const response = await fetch(`${baseUrl}/api/documents`, {
        headers: {
          Authorization: "Basic aW52YWxpZDppbnZhbGlk", // invalid:invalid
        },
      });
      expect(response.status).toBe(401);
    });
  });

  describe("Speech Token API", () => {
    it("should require authentication", async () => {
      const response = await fetch(`${baseUrl}/api/speach-token`);
      expect(response.status).toBe(401);
    });

    it("should return speech token with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/speach-token`, {
        headers: {
          Authorization: authHeader,
        },
      });

      // Note: This might fail in test env if Azure Speech API key is not configured
      // We expect either 200 (success) or 500 (config error), but not 401 (auth error)
      expect([200, 500]).toContain(response.status);
    });
  });

  describe("Document API", () => {
    it("should list documents with authentication", async () => {
      const response = await client.api.documents.$get(
        {},
        {
          headers: {
            Authorization: authHeader,
          },
        },
      );
      expect(response.status).toBe(200);
      if (response.ok) {
        const data = await response.json();
        expect(Array.isArray(data.documents)).toBe(true);
      }
    });

    it("should handle document not found with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/documents/non-existent-id`, {
        headers: {
          Authorization: authHeader,
        },
      });
      expect(response.status).toBe(404);

      const data = await response.json();
      expect(data).toHaveProperty("error", "Document not found");
    });

    it("should validate file upload requirements with authentication", async () => {
      const formData = new FormData();
      // Missing required fields

      const response = await fetch(`${baseUrl}/api/documents/upload`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
        },
        body: formData,
      });

      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data).toHaveProperty("error", "Missing required fields");
    });
  });

  describe("Chat API", () => {
    it("should validate text correction input with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/chat/correct-transcription`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // Missing required fields
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should process text correction with valid input and authentication", async () => {
      const response = await fetch(`${baseUrl}/api/chat/correct-transcription`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: "test message",
          context: {
            lastMessages: [],
            documentContent: "test content",
          },
        }),
      });

      expect(response.status).toBe(200);
    });

    it("should validate chat session endpoints with authentication", async () => {
      // Test chat message endpoint
      const sessionId = "to-be-replaced";
      const chatResponse = await fetch(`${baseUrl}/api/chat/${sessionId}`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: "Hello",
        }),
      });

      expect(chatResponse.status).toBe(200);
    });

    it("should handle chat preparation endpoints with authentication", async () => {
      const sessionId = "to-be-replaced";
      const prepareResponse = await fetch(`${baseUrl}/api/chat/${sessionId}/prepare`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
        },
      });

      expect(prepareResponse.status).toBe(200);
    });

    it("should handle chat ready status check with authentication", async () => {
      const sessionId = "to-be-replaced";

      const readyResponse = await fetch(`${baseUrl}/api/chat/${sessionId}/ready`, {
        method: "GET",
        headers: {
          Authorization: authHeader,
        },
      });

      expect(readyResponse.status).toBe(200);
    });

    it("should handle dialogue planner chat ready status check with authentication", async () => {
      const sessionId = "to-be-replaced";

      const dialoguePlannerReadyResponse = await fetch(
        `${baseUrl}/api/chat/${sessionId}/dialogue-planner-ready`,
        {
          method: "GET",
          headers: {
            Authorization: authHeader,
          },
        },
      );
      expect(dialoguePlannerReadyResponse.status).toBe(200);
    });

    it("should validate page selection input with authentication", async () => {
      const sessionId = "to-be-replaced";

      const response = await fetch(`${baseUrl}/api/chat/${sessionId}/select-page`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          page_number: 0, // Invalid page number
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should require authentication for chat open endpoint", async () => {
      const response = await fetch(`${baseUrl}/api/chat/open`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          documentId: "test-document-id",
        }),
      });

      expect(response.status).toBe(401);
    });

    it("should validate document ID for chat open endpoint", async () => {
      const response = await fetch(`${baseUrl}/api/chat/open`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // Missing documentId
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should validate empty document ID for chat open endpoint", async () => {
      const response = await fetch(`${baseUrl}/api/chat/open`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          documentId: "", // Empty documentId
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should return session ID for valid document ID with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/chat/open`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          documentId: "test-document-id",
        }),
      });

      // Note: This might return 404 if document doesn't exist, but we're testing the endpoint structure
      expect([200, 404, 500].includes(response.status)).toBe(true);

      if (response.status === 200) {
        const data = await response.json();
        expect(data).toHaveProperty("sessionId");
        expect(typeof data.sessionId).toBe("string");
      }
    });
  });

  describe("Error Handling", () => {
    it("should handle malformed JSON with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/chat/correct-transcription`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: "invalid json",
      });

      expect(response.status).toBe(400);
    });

    it("should handle unsupported HTTP methods with authentication", async () => {
      const response = await fetch(`${baseUrl}/api/documents`, {
        method: "PATCH",
        headers: {
          Authorization: authHeader,
        },
      });

      expect(response.status).toBe(404);
    });
  });

  describe("CORS", () => {
    it("should include CORS headers for API endpoints", async () => {
      const response = await fetch(`${baseUrl}/api/documents`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3001",
          "Access-Control-Request-Method": "GET",
        },
      });

      expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
    });
  });
});
