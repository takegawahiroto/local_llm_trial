import { beforeEach, describe, expect, test } from "vitest";

import { DIContainer } from "@core/shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";
import { setupPgLiteDb, createTestFile, createTempDir } from "@core/test-shared";

import { registerUserContext, userUseCaseProvider, type UserUseCase } from "@core/user";
import {
  registerDocumentContext,
  documentUploadUseCaseProvider,
  LocalDocumentStorage,
  type DocumentUploadUseCase,
  type UploadDocumentInput,
} from "@core/document";

import type { ConversationPort, MessageCorrectionPort } from "./ports";
import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  ChatValidationError,
  AIModuleCommunicationError,
  MessageCorrectionError,
  registerChatMessageUseCase,
  type SendMessageInput,
  type CorrectMessageInput,
  type CreateChatSessionInput,
  type ChatMessageUseCase,
  type ChatSessionUseCase,
  chatMessageUseCaseProvider,
  chatSessionUseCaseProvider,
  registerChatSessionUseCase,
} from "..";

// モック対話ポート
class MockConversationPort implements ConversationPort {
  private shouldFail = false;

  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async sendMessage(sessionId: string, humanMessage: string): Promise<string> {
    if (this.shouldFail) {
      throw new Error("AI module communication failed");
    }
    return `AI response to: ${humanMessage}`;
  }

  async getPageContent(
    userId: string,
    sessionId: string,
    documentId: string,
  ): Promise<import("./ports").PageContentInfo> {
    if (this.shouldFail) {
      throw new Error("Failed to get page content");
    }
    return {
      title: "Sample Page Title",
      markdownContent: "# Sample Content\n\nThis is a sample markdown content.",
    };
  }
}

// モックメッセージ補正ポート
class MockMessageCorrectionPort implements MessageCorrectionPort {
  private shouldFail = false;

  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async correctMessage(
    message: string,
    context: { lastMessages: string[]; documentContent: string },
  ): Promise<string> {
    if (this.shouldFail) {
      throw new Error("Message correction failed");
    }
    return `Corrected: ${message}`;
  }
}

describe("Chat.MessageUseCase", () => {
  let mockConversationPort: MockConversationPort;
  let mockMessageCorrection: MockMessageCorrectionPort;
  let chatMessageUseCase: ChatMessageUseCase;
  let chatSessionUseCase: ChatSessionUseCase;

  let userUseCase: UserUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let container: DIContainer;

  let testFilePath: string;

  beforeEach(async () => {
    mockConversationPort = new MockConversationPort();
    mockMessageCorrection = new MockMessageCorrectionPort();
    container = new DIContainer();
    await setupPgLiteDb(container);
    const tempDir = createTempDir();

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentContext(container, {
      db: { type: "drizzlePg" },
      analysisQueue: {
        enqueue: async () => {},
      },
      storage: new LocalDocumentStorage(tempDir),
    });
    registerChatSessionUseCase(container, {
      db: { type: "drizzlePg" },
    });
    registerChatMessageUseCase(container, {
      db: { type: "drizzlePg" },
      conversationPort: mockConversationPort,
      messageCorrectionPort: mockMessageCorrection,
    });

    chatMessageUseCase = await container.resolve(chatMessageUseCaseProvider);
    chatSessionUseCase = await container.resolve(chatSessionUseCaseProvider);
    userUseCase = await container.resolve(userUseCaseProvider);
    documentUploadUseCase = await container.resolve(documentUploadUseCaseProvider);

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("ChatMessageUseCase", () => {
    test("sendMessage でメッセージを送信してAI応答を受信できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "メッセージテストユーザー",
          roles: ["expert"],
        });

        // テスト用ファイルを作成

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // メッセージ送信
        const messageInput: SendMessageInput = {
          sessionId,
          userId,
          humanMessage: "こんにちは",
        };

        const aiResponse = await chatMessageUseCase.sendMessage(messageInput);

        expect(aiResponse).toBe("AI response to: こんにちは");

        // メッセージが保存されていることを確認
        const messages = await chatMessageUseCase.getMessagesBySessionId(sessionId);
        expect(messages).toHaveLength(2); // 人間のメッセージとAIの応答
        expect(messages[0].sender).toBe("HUMAN");
        expect(messages[0].content).toBe("こんにちは");
        expect(messages[1].sender).toBe("AI");
        expect(messages[1].content).toBe("AI response to: こんにちは");
      });
    });

    test("存在しない対話セッションにメッセージ送信するとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "エラーテストユーザー",
          roles: ["expert"],
        });

        // 存在しない対話セッションIDでメッセージ送信
        const messageInput: SendMessageInput = {
          sessionId: "non-existent-session-id",
          userId,
          humanMessage: "テストメッセージ",
        };

        await expect(chatMessageUseCase.sendMessage(messageInput)).rejects.toThrow(
          ChatSessionNotFoundError,
        );
      });
    });

    test("他ユーザーの対話セッションにメッセージ送信するとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
      
            // 準備
            const user1Id = await userUseCase.createUser({
              name: "ユーザー1",
              roles: ["expert"],
            });
      
            const user2Id = await userUseCase.createUser({
              name: "ユーザー2",
              roles: ["expert"],
            });
      
            const uploadInput: UploadDocumentInput = {
              ownerId: user1Id,
              tempLocalFilePath: testFilePath,
            };
      
            const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      
            // ユーザー1で対話セッション作成
            const sessionInput: CreateChatSessionInput = {
              userId: user1Id,
              documentId,
            };
      
            const sessionId = await chatSessionUseCase.createChatSession(sessionInput);
      
            // ユーザー2がメッセージ送信しようとするとエラー
            const messageInput: SendMessageInput = {
              sessionId,
              userId: user2Id,
              humanMessage: "テストメッセージ",
            };
      
            await expect(chatMessageUseCase.sendMessage(messageInput)).rejects.toThrow(
              ChatSessionPermissionDeniedError,
            );
      });
    });

    test("メッセージ内容が10000文字を超えるとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
      
            // 準備
            const userId = await userUseCase.createUser({
              name: "バリデーションテストユーザー",
              roles: ["expert"],
            });
      
            const uploadInput: UploadDocumentInput = {
              ownerId: userId,
              tempLocalFilePath: testFilePath,
            };
      
            const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      
            // 対話セッション作成
            const sessionInput: CreateChatSessionInput = {
              userId,
              documentId,
            };
      
            const sessionId = await chatSessionUseCase.createChatSession(sessionInput);
      
            // 10000文字を超えるメッセージ
            const longMessage = "a".repeat(10001);
      
            const messageInput: SendMessageInput = {
              sessionId,
              userId,
              humanMessage: longMessage,
            };
      
            await expect(chatMessageUseCase.sendMessage(messageInput)).rejects.toThrow(
              ChatValidationError,
            );
      });
    });

    test("AIモジュール通信失敗時にエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
      
            // 準備
            const userId = await userUseCase.createUser({
              name: "AI通信エラーテストユーザー",
              roles: ["expert"],
            });
      
            const uploadInput: UploadDocumentInput = {
              ownerId: userId,
              tempLocalFilePath: testFilePath,
            };
      
            const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      
            // 対話セッション作成
            const sessionInput: CreateChatSessionInput = {
              userId,
              documentId,
            };
      
            const sessionId = await chatSessionUseCase.createChatSession(sessionInput);
      
            // 対話ポートを失敗するように設定
            mockConversationPort.setShouldFail(true);
      
            const messageInput: SendMessageInput = {
              sessionId,
              userId,
              humanMessage: "テストメッセージ",
            };
      
            await expect(chatMessageUseCase.sendMessage(messageInput)).rejects.toThrow(
              AIModuleCommunicationError,
            );
      });
    });

    test("correctMessage でメッセージを補正できる", async () => {
      const input: CorrectMessageInput = {
        userId: "test-user-id",
        message: "テスト メッセージ",
        context: {
          lastMessages: ["前のメッセージ1", "前のメッセージ2"],
          documentContent: "ドキュメント内容",
        },
      };

      const correctedMessage = await chatMessageUseCase.correctMessage(input);

      expect(correctedMessage).toBe("Corrected: テスト メッセージ");
    });

    test("メッセージ補正で入力値が不正だとエラーになる", async () => {
      // ユーザーIDが空
      const input1: CorrectMessageInput = {
        userId: "",
        message: "テストメッセージ",
        context: {
          lastMessages: [],
          documentContent: "",
        },
      };

      await expect(chatMessageUseCase.correctMessage(input1)).rejects.toThrow(ChatValidationError);

      // メッセージが10000文字を超える
      const input2: CorrectMessageInput = {
        userId: "test-user-id",
        message: "a".repeat(10001),
        context: {
          lastMessages: [],
          documentContent: "",
        },
      };

      await expect(chatMessageUseCase.correctMessage(input2)).rejects.toThrow(ChatValidationError);

      // 直近メッセージが100件を超える
      const input3: CorrectMessageInput = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: Array(101).fill("メッセージ"),
          documentContent: "",
        },
      };

      await expect(chatMessageUseCase.correctMessage(input3)).rejects.toThrow(ChatValidationError);

      // ドキュメント内容が10000文字を超える
      const input4: CorrectMessageInput = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: [],
          documentContent: "a".repeat(10001),
        },
      };

      await expect(chatMessageUseCase.correctMessage(input4)).rejects.toThrow(ChatValidationError);
    });

    test("メッセージ補正サービス失敗時にエラーになる", async () => {
      // メッセージ補正ポートを失敗するように設定
      mockMessageCorrection.setShouldFail(true);

      const input: CorrectMessageInput = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: [],
          documentContent: "",
        },
      };

      await expect(chatMessageUseCase.correctMessage(input)).rejects.toThrow(
        MessageCorrectionError,
      );
    });

    test("getPageContent でページ内容を取得できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
      
            // 準備
            const userId = await userUseCase.createUser({
              name: "ページ内容取得テストユーザー",
              roles: ["expert"],
            });
      
            const uploadInput: UploadDocumentInput = {
              ownerId: userId,
              tempLocalFilePath: testFilePath,
            };
      
            const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      
            // 対話セッション作成
            const sessionInput: CreateChatSessionInput = {
              userId,
              documentId,
            };
      
            const sessionId = await chatSessionUseCase.createChatSession(sessionInput);
      
            // ページ内容取得
            const getPageContentInput = {
              userId,
              documentId,
              sessionId,
            };
      
            const pageContent = await chatMessageUseCase.getPageContent(getPageContentInput);
      
            expect(pageContent.title).toBe("Sample Page Title");
            expect(pageContent.markdownContent).toBe(
              "# Sample Content\n\nThis is a sample markdown content.",
            );
      });
    });

    test("getMessagesBySessionId でセッションのメッセージ一覧を取得できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
      
            // 準備
            const userId = await userUseCase.createUser({
              name: "メッセージ一覧テストユーザー",
              roles: ["expert"],
            });
      
            const uploadInput: UploadDocumentInput = {
              ownerId: userId,
              tempLocalFilePath: testFilePath,
            };
      
            const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      
            // 対話セッション作成
            const sessionInput: CreateChatSessionInput = {
              userId,
              documentId,
            };
      
            const sessionId = await chatSessionUseCase.createChatSession(sessionInput);
      
            // 複数メッセージ送信
            await chatMessageUseCase.sendMessage({
              sessionId,
              userId,
              humanMessage: "最初のメッセージ",
            });
      
            await chatMessageUseCase.sendMessage({
              sessionId,
              userId,
              humanMessage: "2番目のメッセージ",
            });
      
            // メッセージ一覧取得
            const messages = await chatMessageUseCase.getMessagesBySessionId(sessionId);
      
            expect(messages).toHaveLength(4); // 人間×2 + AI×2
            expect(messages[0].sender).toBe("HUMAN");
            expect(messages[0].content).toBe("最初のメッセージ");
            expect(messages[1].sender).toBe("AI");
            expect(messages[1].content).toBe("AI response to: 最初のメッセージ");
            expect(messages[2].sender).toBe("HUMAN");
            expect(messages[2].content).toBe("2番目のメッセージ");
            expect(messages[3].sender).toBe("AI");
            expect(messages[3].content).toBe("AI response to: 2番目のメッセージ");
      });
    });
  });
});
