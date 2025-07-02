import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChatMessageModel,
  ChatSessionId,
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  MessageCorrectionError,
} from "../domain/chat/index.js";
import { DocumentId } from "../domain/document/index.js";
import { UserId, UserNotFoundError } from "../domain/user/index.js";
import {
  checkChatPreparationStatus,
  correctChatMessage,
  deleteChatSession,
  getChatSessions,
  getChatSummary,
  getDocumentForChat,
  getMessagesBySessionId,
  getUserActiveSessions,
  prepareChatSession,
  sendMessage,
  updateChatSessionStatus,
} from "./chat.js";
import {
  createMockAIModulePort,
  createMockChatMessageRepository,
  createMockChatSessionRepository,
  createMockDocumentRepository,
  createMockTextCorrectionPort,
  createMockTransactionManager,
  createMockUserRepository,
  expectRepositoryError,
  testDocument,
  testDocumentDataForAI,
  testSession,
  testUser,
  testUserDataForAI,
} from "./utils-test.js";

describe("chat usecase", () => {
  const deps = {
    transactionManager: createMockTransactionManager(),
    chatSessionRepository: createMockChatSessionRepository(),
    chatMessageRepository: createMockChatMessageRepository(),
    userRepository: createMockUserRepository(),
    documentRepository: createMockDocumentRepository(),
    textCorrectionPort: createMockTextCorrectionPort(),
    aiModulePort: createMockAIModulePort(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    deps.transactionManager.executeInTx.mockImplementation((callback) => callback());
  });

  describe("getChatSessions", () => {
    it("正常に対話セッション一覧を取得できる", async () => {
      const mockSessions = [testSession];

      deps.chatSessionRepository.findByUserIdAndDocumentId.mockResolvedValue(mockSessions);

      const result = await getChatSessions({
        input: { userId: "user-123", documentId: "doc-123" },
        ...deps,
      });

      expect(result).toEqual(mockSessions);
      expect(deps.chatSessionRepository.findByUserIdAndDocumentId).toHaveBeenCalledWith(
        undefined,
        UserId.fromString("user-123"),
        DocumentId.fromString("doc-123"),
      );
    });

    it("リポジトリエラーをハンドリングする", async () => {
      deps.chatSessionRepository.findByUserIdAndDocumentId.mockImplementation(() =>
        Promise.reject(new Error("Repository error")),
      );

      try {
        await getChatSessions({
          input: { userId: "user-123", documentId: "doc-123" },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "Repository error");
      }
    });
  });

  describe("deleteChatSession", () => {
    it("正常に対話セッションを削除できる", async () => {
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);

      await deleteChatSession({
        input: { sessionId: "session-123", requesterId: "user-123" },
        ...deps,
      });

      expect(deps.chatSessionRepository.findById).toHaveBeenCalledWith(
        undefined,
        ChatSessionId.fromString("session-123"),
      );
      expect(deps.chatMessageRepository.deleteBySessionId).toHaveBeenCalledWith(
        undefined,
        ChatSessionId.fromString("session-123"),
      );
      expect(deps.chatSessionRepository.delete).toHaveBeenCalledWith(
        undefined,
        ChatSessionId.fromString("session-123"),
      );
    });

    it("存在しないセッション削除時にエラーを投げる", async () => {
      deps.chatSessionRepository.findById.mockResolvedValue(null);

      await expect(
        deleteChatSession({
          input: { sessionId: "session-123", requesterId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow(ChatSessionNotFoundError);
    });

    it("権限がない場合はエラーを投げる", async () => {
      const sessionWithDifferentUser = {
        ...testSession,
        userId: UserId.fromString("user-456"),
      };

      deps.chatSessionRepository.findById.mockResolvedValue(sessionWithDifferentUser);

      await expect(
        deleteChatSession({
          input: { sessionId: "session-123", requesterId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow(ChatSessionPermissionDeniedError);
    });
  });

  describe("updateChatSessionStatus", () => {
    it("正常にセッションステータスを更新できる", async () => {
      // No need to mock void return methods

      await updateChatSessionStatus({
        input: { sessionId: "session-123", status: "PROCESSING" },
        ...deps,
      });

      expect(deps.chatSessionRepository.updateStatus).toHaveBeenCalledWith(
        undefined,
        ChatSessionId.fromString("session-123"),
        "PROCESSING",
      );
    });
  });

  describe("getUserActiveSessions", () => {
    it("正常にユーザーのアクティブセッション一覧を取得できる", async () => {
      const mockSummaries = [
        { id: "session-1", title: "Chat 1" },
        { id: "session-2", title: "Chat 2" },
      ];
      const mockSessions = [
        {
          id: ChatSessionId.fromString("session-1"),
          userId: UserId.fromString("user-123"),
          documentId: DocumentId.fromString("doc-123"),
          status: "READY" as const,
          deleted: false,
          createdAt: new Date(),
          lastUpdatedAt: new Date(),
        },
        {
          id: ChatSessionId.fromString("session-2"),
          userId: UserId.fromString("user-123"),
          documentId: DocumentId.fromString("doc-456"),
          status: "PROCESSING" as const,
          deleted: false,
          createdAt: new Date(),
          lastUpdatedAt: new Date(),
        },
      ];

      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.chatSessionRepository.findSummariesByUserId.mockResolvedValue(mockSummaries);
      deps.chatSessionRepository.findById
        .mockResolvedValueOnce(mockSessions[0])
        .mockResolvedValueOnce(mockSessions[1]);

      const result = await getUserActiveSessions({
        input: { userId: "user-123" },
        ...deps,
      });

      expect(result).toEqual(mockSessions);
      expect(deps.userRepository.getUserById).toHaveBeenCalledWith(
        undefined,
        UserId.fromString("user-123"),
      );
    });

    it("存在しないユーザーの場合はエラーを投げる", async () => {
      deps.userRepository.getUserById.mockResolvedValue(null);

      await expect(
        getUserActiveSessions({
          input: { userId: "user-123" },
          ...deps,
        }),
      ).rejects.toThrow(UserNotFoundError);
    });
  });

  describe("correctChatMessage", () => {
    it("正常にメッセージを補正できる", async () => {
      const correctedMessage = "This is a corrected message.";
      deps.textCorrectionPort.correctMessage.mockResolvedValue(correctedMessage);

      const result = await correctChatMessage({
        input: {
          userId: "user-123",
          message: "This is original message.",
          context: {
            lastMessages: ["Previous message 1", "Previous message 2"],
            documentContent: "Document content for context",
          },
        },
        ...deps,
      });

      expect(result).toBe(correctedMessage);
      expect(deps.textCorrectionPort.correctMessage).toHaveBeenCalledWith(
        "This is original message.",
        expect.any(Object), // CorrectionContext
      );
    });

    it("補正処理でエラーが発生した場合はMessageCorrectionErrorを投げる", async () => {
      deps.textCorrectionPort.correctMessage.mockImplementation(() =>
        Promise.reject(new Error("Correction service error")),
      );

      await expect(
        correctChatMessage({
          input: {
            userId: "user-123",
            message: "Test message",
            context: {
              lastMessages: [],
              documentContent: "Document content",
            },
          },
          textCorrectionPort: deps.textCorrectionPort,
        }),
      ).rejects.toThrow(MessageCorrectionError);
    });
  });

  describe("getMessagesBySessionId", () => {
    it("正常にセッション別メッセージを取得できる", async () => {
      const mockMessages = [
        ChatMessageModel.createHumanMessage({
          sessionId: ChatSessionId.fromString("session-123"),
          userId: UserId.fromString("user-123"),
          content: "Hello",
        }),
        ChatMessageModel.createAIMessage({
          sessionId: ChatSessionId.fromString("session-123"),
          userId: UserId.fromString("user-123"),
          content: "Hi there!",
        }),
      ];

      deps.chatMessageRepository.findBySessionId.mockResolvedValue(mockMessages);

      const result = await getMessagesBySessionId({
        input: { sessionId: "session-123", userId: "user-123" },
        ...deps,
      });

      expect(result).toEqual(mockMessages);
      expect(deps.chatMessageRepository.findBySessionId).toHaveBeenCalledWith(
        undefined,
        ChatSessionId.fromString("session-123"),
      );
    });
  });

  describe("getDocumentForChat", () => {
    it("正常にチャット用ドキュメントを取得できる", async () => {
      const mockSession = {
        id: ChatSessionId.fromString("session-123"),
        userId: UserId.fromString("user-123"),
        documentId: DocumentId.fromString("doc-123"),
        status: "READY" as const,
        deleted: false,
        createdAt: new Date(),
        lastUpdatedAt: new Date(),
        lastStatusUpdated: new Date(),
      };
      const mockMarkdownContent = "# Document Content\n\nThis is the document content.";
      const expectedResult = {
        title: "Test Document",
        markdownContent: mockMarkdownContent,
      };

      // リポジトリのモックを設定して権限チェックを通す
      deps.chatSessionRepository.findById.mockResolvedValue(mockSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.getPageContent.mockResolvedValue(mockMarkdownContent);

      const result = await getDocumentForChat({
        input: { sessionId: "session-123", userId: "user-123" },
        ...deps,
      });

      expect(result).toEqual(expectedResult);
      expect(deps.aiModulePort.getPageContent).toHaveBeenCalledWith(
        testUserDataForAI,
        mockSession.id,
        testDocumentDataForAI,
      );
    });
  });

  describe("sendMessage", () => {
    it("正常にメッセージを送信できる", async () => {
      const mockSession = {
        id: ChatSessionId.fromString("session-123"),
        userId: UserId.fromString("user-123"),
        documentId: DocumentId.fromString("doc-123"),
        status: "READY" as const,
        deleted: false,
        createdAt: new Date(),
        lastUpdatedAt: new Date(),
        lastStatusUpdated: new Date(),
      };
      const mockUser = {
        id: UserId.fromString("user-123"),
        name: "Test User",
        department: "Engineering",
        roles: ["admin"],
      };
      const mockDocument = {
        id: DocumentId.fromString("doc-123"),
        ownerId: "user-123",
        title: "Test Document",
        filename: "test.pdf",
        filePath: "documents/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf" as const,
        analysisResult: { status: "COMPLETED" as const },
      };
      const mockAIResponse = {
        content: "AI response content",
        displayContent: "AI display content",
        chatFinished: false,
      };

      // リポジトリのモックを設定して権限チェックを通す
      deps.chatSessionRepository.findById.mockResolvedValue(mockSession);
      deps.userRepository.getUserById.mockResolvedValue(mockUser);
      deps.documentRepository.findById.mockResolvedValue(mockDocument);
      deps.aiModulePort.sendMessage.mockResolvedValue(mockAIResponse);

      const result = await sendMessage({
        input: {
          sessionId: "session-123",
          userId: "user-123",
          humanMessage: "Hello AI",
          isFirstMessage: false,
        },
        ...deps,
      });

      expect(result).toEqual(mockAIResponse);
      expect(deps.aiModulePort.sendMessage).toHaveBeenCalledWith(
        testUserDataForAI,
        "session-123",
        "Hello AI",
        false,
      );
    });
  });

  describe("getChatSummary", () => {
    it("正常にチャット要約を取得できる", async () => {
      const mockSession = {
        id: ChatSessionId.fromString("session-123"),
        userId: UserId.fromString("user-123"),
        documentId: DocumentId.fromString("doc-123"),
        status: "READY" as const,
        deleted: false,
        createdAt: new Date(),
        lastUpdatedAt: new Date(),
      };
      const mockSummary = "This is a chat summary.";

      // リポジトリのモックを設定して権限チェックを通す
      deps.chatSessionRepository.findById.mockResolvedValue(mockSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.getChatSummary.mockResolvedValue(mockSummary);

      const result = await getChatSummary({
        input: { sessionId: "session-123", userId: "user-123" },
        ...deps,
      });

      expect(result).toBe(mockSummary);
      expect(deps.aiModulePort.getChatSummary).toHaveBeenCalledWith(
        testUserDataForAI,
        mockSession.id,
        testDocumentDataForAI,
      );
    });
  });

  describe("prepareChatSession", () => {
    it("正常にチャットセッションを準備できる", async () => {
      // リポジトリのモックを設定して権限チェックを通す
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      // No need to mock void return methods

      await prepareChatSession({
        input: { sessionId: "session-123", userId: "user-123" },
        ...deps,
      });

      expect(deps.aiModulePort.prepareChatSession).toHaveBeenCalledWith(
        testUserDataForAI,
        testSession.id,
        testDocumentDataForAI,
      );
    });
  });

  describe("checkChatPreparationStatus", () => {
    it("正常にチャット準備状況を確認できる", async () => {
      // リポジトリのモックを設定して権限チェックを通す
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.checkChatPreparationStatus.mockResolvedValue(true);

      const result = await checkChatPreparationStatus({
        input: { sessionId: "session-123", userId: "user-123" },
        ...deps,
      });

      expect(result).toBe(true);
      expect(deps.aiModulePort.checkChatPreparationStatus).toHaveBeenCalledWith(
        testUserDataForAI,
        testSession.id,
        testDocumentDataForAI,
      );
    });
  });
});
