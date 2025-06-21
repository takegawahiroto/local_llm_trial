import { beforeEach, describe, expect, test } from "vitest";
import { DIContainer } from "@pkshatechnology/onion-shared";
import { deps } from "@pkshatechnology/toyota-kt-core";
import { type AzureSpeachConfig, createApp } from "./app";

describe("API app", () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let container: DIContainer;

  const mockSpeechConfig: AzureSpeachConfig = {
    apiKey: "test-api-key",
    region: "japaneast",
  };

  beforeEach(async () => {
    container = new DIContainer();

    // Create simple mocks to bypass the actual use case dependencies
    const mockChatUseCase = {
      correctText: () => Promise.resolve("corrected text"),
      sendMessage: () => Promise.resolve("AI response"),
      getChatSummary: () => Promise.resolve("chat summary"),
      prepareChatSession: () => Promise.resolve(),
      checkChatPreparationStatus: () => Promise.resolve(true),
      selectPage: () => Promise.resolve(),
      getSelectablePages: () => Promise.resolve([]),
    };
    
    const mockDocumentManagement = {
      listDocumentsByOwner: () => Promise.resolve([]),
      getDocumentById: () => Promise.resolve(null),
      deleteDocumentById: () => Promise.resolve(),
      transactionManager: {},
      documentRepo: {},
    };
    
    const mockDocumentUpload = {
      uploadDocument: () => Promise.resolve("test-doc-id" as any),
    };
    
    const mockBasicAuth = {
      authenticateUser: () => Promise.resolve({ 
        isAuthenticated: true, 
        userId: "test-user", 
        username: "test-user" 
      }),
    };

    container.registerValue(deps.ChatWithAIUseCase, mockChatUseCase as any);
    container.registerValue(deps.DocumentManagementUseCase, mockDocumentManagement as any);
    container.registerValue(deps.DocumentUploadUseCase, mockDocumentUpload as any);
    container.registerValue(deps.BasicAuthUseCase, mockBasicAuth as any);

    app = await createApp(container, mockSpeechConfig);
  });

  describe("Health endpoint", () => {
    test("GET /health returns ok status", async () => {
      const req = new Request("http://localhost/health");
      const res = await app.request(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json).toEqual({ status: "ok" });
    });
  });

  describe("Speech token endpoint", () => {
    test("GET /api/speach-token requires authentication", async () => {
      const req = new Request("http://localhost/api/speach-token");
      const res = await app.request(req);
      expect(res.status).toBe(401);
    });
  });

  describe("Chat endpoints", () => {
    test("POST /api/chat/correct-transcription requires authentication", async () => {
      const req = new Request("http://localhost/api/chat/correct-transcription", {
        method: "POST",
        body: JSON.stringify({
          message: "test message",
          context: { lastMessages: [], documentContent: "" },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await app.request(req);
      expect(res.status).toBe(401);
    });

    test("POST /api/chat/correct-transcription with valid auth", async () => {
      const req = new Request("http://localhost/api/chat/correct-transcription", {
        method: "POST",
        body: JSON.stringify({
          message: "test message",
          context: { lastMessages: [], documentContent: "" },
        }),
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ=",
        },
      });
      const res = await app.request(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json).toHaveProperty("correctedText");
    });
  });

  describe("Document endpoints", () => {
    test("GET /api/documents requires authentication", async () => {
      const req = new Request("http://localhost/api/documents");
      const res = await app.request(req);
      expect(res.status).toBe(401);
    });

    test("GET /api/documents lists user documents with auth", async () => {
      const req = new Request("http://localhost/api/documents", {
        headers: {
          "Authorization": "Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ=",
        },
      });
      const res = await app.request(req);
      expect(res.status).toBe(200);
    });
  });

  describe("Input validation", () => {
    test("POST /api/chat/correct-transcription validates required fields", async () => {
      const req = new Request("http://localhost/api/chat/correct-transcription", {
        method: "POST",
        body: JSON.stringify({}),
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Basic dGVzdC11c2VyOnRlc3QtcGFzc3dvcmQ=",
        },
      });
      const res = await app.request(req);
      expect(res.status).toBe(400);
    });
  });
});
