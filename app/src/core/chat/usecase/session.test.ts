import { beforeEach, describe, expect, test } from "vitest";

import { createTempDir, createTestFile, setupPgLiteDb, runInTransaction } from "@core/test-shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";
import { DIContainer } from "@core/shared";

import {
  registerUserContext,
  userUseCaseProvider,
  UserNotFoundError,
  type UserUseCase,
} from "@core/user";
import {
  LocalDocumentStorage,
  registerDocumentContext,
  documentUploadUseCaseProvider,
  DocumentNotFoundError,
  type DocumentUploadUseCase,
  type UploadDocumentInput,
} from "@core/document";

import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  chatSessionUseCaseProvider,
  registerChatSessionUseCase,
  type ChatSessionUseCase,
  type CreateChatSessionInput,
} from "..";

describe("Chat.SessionUseCase", () => {
  let userUseCaseInstance: UserUseCase;
  let documentUploadUseCaseInstance: DocumentUploadUseCase;
  let chatSessionUseCaseInstance: ChatSessionUseCase;
  let container: DIContainer;
  let testFilePath: string;

  beforeEach(async () => {
    container = new DIContainer();
    const tempDir = createTempDir();
    await setupPgLiteDb(container);

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentContext(container, {
      db: { type: "drizzlePg" },
      storage: new LocalDocumentStorage(tempDir),
      analysisQueue: {
        enqueue: async () => {},
      },
    });
    registerChatSessionUseCase(container, {
      db: { type: "drizzlePg" },
    });

    userUseCaseInstance = await container.resolve(userUseCaseProvider);
    documentUploadUseCaseInstance = await container.resolve(documentUploadUseCaseProvider);
    chatSessionUseCaseInstance = await container.resolve(chatSessionUseCaseProvider);

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("ChatSessionUseCase", () => {
    test("createChatSession で対話セッションを作成できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "佐藤花子",
          roles: ["expert"],
        });

        // テスト用ファイルを作成

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // 対話セッション作成
        const input: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCaseInstance.createChatSession(input);

        expect(sessionId).toBeDefined();
        expect(typeof sessionId).toBe("string");
        expect(sessionId.length).toBeGreaterThan(0);
      });
    });

    test("存在しないユーザーで対話セッション作成するとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "テストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // 存在しないユーザーIDで対話セッション作成
        const input: CreateChatSessionInput = {
          userId: "non-existent-user-id",
          documentId,
        };

        await expect(chatSessionUseCaseInstance.createChatSession(input)).rejects.toThrow(
          UserNotFoundError,
        );
      });
    });

    test("存在しないドキュメントで対話セッション作成するとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "テストユーザー",
          roles: ["expert"],
        });

        // 存在しないドキュメントIDで対話セッション作成
        const input: CreateChatSessionInput = {
          userId,
          documentId: "non-existent-document-id",
        };

        await expect(chatSessionUseCaseInstance.createChatSession(input)).rejects.toThrow(
          DocumentNotFoundError,
        );
      });
    });

    test("listChatSessions で対話セッション一覧を取得できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "リストテストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // 対話セッション作成
        const input: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCaseInstance.createChatSession(input);

        // 対話セッション一覧取得
        const sessions = await chatSessionUseCaseInstance.listChatSessions(userId);

        expect(sessions).toHaveLength(1);
        expect(sessions[0].id).toBe(sessionId);
        expect(sessions[0].userId).toBe(userId);
        expect(sessions[0].documentId).toBe(documentId);
      });
    });

    test("getChatSessions でユーザーとドキュメント指定で対話セッション一覧を取得できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "取得テストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // 対話セッション作成
        const input: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCaseInstance.createChatSession(input);

        // 対話セッション取得
        const sessions = await chatSessionUseCaseInstance.getChatSessions(userId, documentId);

        expect(sessions).toHaveLength(1);
        expect(sessions[0].id).toBe(sessionId);
        expect(sessions[0].userId).toBe(userId);
        expect(sessions[0].documentId).toBe(documentId);
        expect(sessions[0].deleted).toBe(false);
      });
    });

    test("deleteChatSession で対話セッションを削除できる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "削除テストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // 対話セッション作成
        const input: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCaseInstance.createChatSession(input);

        // 作成確認
        const sessionsBeforeDelete = await chatSessionUseCaseInstance.getChatSessions(
          userId,
          documentId,
        );
        expect(sessionsBeforeDelete).toHaveLength(1);

        // 対話セッション削除
        await chatSessionUseCaseInstance.deleteChatSession(sessionId, userId);

        // 削除確認
        const sessionsAfterDelete = await chatSessionUseCaseInstance.getChatSessions(
          userId,
          documentId,
        );
        expect(sessionsAfterDelete).toHaveLength(0);
      });
    });

    test("存在しない対話セッションを削除するとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const userId = await userUseCaseInstance.createUser({
          name: "エラーテストユーザー",
          roles: ["expert"],
        });

        // 存在しない対話セッションIDで削除
        await expect(
          chatSessionUseCaseInstance.deleteChatSession("non-existent-session-id", userId),
        ).rejects.toThrow(ChatSessionNotFoundError);
      });
    });

    test("他ユーザーの対話セッションを削除しようとするとエラーになる", async () => {
      const txManager = await container.resolve(drizzlePgTransactionManager.token);
      await txManager.executeInTx(async () => {
        // 準備
        const user1Id = await userUseCaseInstance.createUser({
          name: "ユーザー1",
          roles: ["expert"],
        });

        const user2Id = await userUseCaseInstance.createUser({
          name: "ユーザー2",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: user1Id,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCaseInstance.uploadDocument(uploadInput);

        // ユーザー1で対話セッション作成
        const input: CreateChatSessionInput = {
          userId: user1Id,
          documentId,
        };

        const sessionId = await chatSessionUseCaseInstance.createChatSession(input);

        // ユーザー2が削除しようとするとエラー
        await expect(
          chatSessionUseCaseInstance.deleteChatSession(sessionId, user2Id),
        ).rejects.toThrow(ChatSessionPermissionDeniedError);
      });
    });
  });
});
