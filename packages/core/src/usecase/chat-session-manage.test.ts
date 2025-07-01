import { beforeEach, describe, expect, test } from "vitest";
import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
} from "../domain/chat/index.js";
import { DocumentNotFoundError } from "../domain/document/index.js";
import { UserNotFoundError } from "../domain/user/index.js";
import type { ChatSessionUseCase } from "./chat-session-manage.js";
import type { DocumentUploadUseCase, UploadDocumentInput } from "./document-upload.js";
import { createTestFile, setupDbAndContainer } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Chat.SessionUseCase", () => {
  let userUseCase: UserProfileUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let chatSessionUseCase: ChatSessionUseCase;
  let testFilePath: string;

  beforeEach(async () => {
    const { tokens, container } = await setupDbAndContainer();

    // Create use cases
    userUseCase = await container.resolve(tokens.userProfileUseCase);
    documentUploadUseCase = await container.resolve(tokens.documentUploadUseCase);
    chatSessionUseCase = await container.resolve(tokens.chatSessionUseCase);
    testFilePath = await createTestFile("sample.pdf");
  });

  describe("ChatSessionUseCase", () => {
    test("createChatSession で対話セッションを作成できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-1",
        name: "佐藤花子",
        roles: ["expert"],
      });

      // テスト用ファイルを作成

      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション作成
      const input = {
        userId,
        documentId,
      };

      const sessionId = await chatSessionUseCase.createChatSession(input);

      expect(sessionId).toBeDefined();
      expect(typeof sessionId).toBe("string");
      expect(sessionId.length).toBeGreaterThan(0);
    });

    test("存在しないユーザーで対話セッション作成するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-2",
        name: "テストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 存在しないユーザーIDで対話セッション作成
      const input = {
        userId: "non-existent-user-id",
        documentId,
      };

      await expect(chatSessionUseCase.createChatSession(input)).rejects.toThrow(UserNotFoundError);
    });

    test("存在しないドキュメントで対話セッション作成するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-3",
        name: "テストユーザー",
        roles: ["expert"],
      });

      // 存在しないドキュメントIDで対話セッション作成
      const input = {
        userId,
        documentId: "non-existent-document-id",
      };

      await expect(chatSessionUseCase.createChatSession(input)).rejects.toThrow(
        DocumentNotFoundError,
      );
    });

    test("listChatSessions で対話セッション一覧を取得できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "list-test-user",
        name: "リストテストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション作成
      const input = {
        userId,
        documentId,
      };

      const sessionId = await chatSessionUseCase.createChatSession(input);

      // 対話セッション一覧取得
      const sessions = await chatSessionUseCase.listChatSessions({ userId });

      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe(sessionId);
      expect(sessions[0].userId).toBe(userId);
      expect(sessions[0].documentId).toBe(documentId);
    });

    test("getChatSessions でユーザーとドキュメント指定で対話セッション一覧を取得できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "get-test-user",
        name: "取得テストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション作成
      const input = {
        userId,
        documentId,
      };

      const sessionId = await chatSessionUseCase.createChatSession(input);

      // 対話セッション取得
      const sessions = await chatSessionUseCase.getChatSessions({ userId, documentId });

      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe(sessionId);
      expect(sessions[0].userId).toBe(userId);
      expect(sessions[0].documentId).toBe(documentId);
      expect(sessions[0].deleted).toBe(false);
    });

    test("deleteChatSession で対話セッションを削除できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "delete-test-user",
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション作成
      const input = {
        userId,
        documentId,
      };

      const sessionId = await chatSessionUseCase.createChatSession(input);

      // 作成確認
      const sessionsBeforeDelete = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(sessionsBeforeDelete).toHaveLength(1);

      // 対話セッション削除
      await chatSessionUseCase.deleteChatSession({ sessionId, requesterId: userId });

      // 削除確認
      const sessionsAfterDelete = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(sessionsAfterDelete).toHaveLength(0);
    });

    test("存在しない対話セッションを削除するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "error-test-user",
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      // 存在しない対話セッションIDで削除
      await expect(
        chatSessionUseCase.deleteChatSession({
          sessionId: "non-existent-session-id",
          requesterId: userId,
        }),
      ).rejects.toThrow(ChatSessionNotFoundError);
    });

    test("他ユーザーの対話セッションを削除しようとするとエラーになる", async () => {
      // 準備
      const user1Id = await userUseCase.upsertUser({
        id: "multi-user-1",
        name: "ユーザー1",
        roles: ["expert"],
      });

      const user2Id = await userUseCase.upsertUser({
        id: "multi-user-2",
        name: "ユーザー2",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: user1Id,
        tempLocalFilePath: testFilePath,
        title: "ユーザー1のドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // ユーザー1で対話セッション作成
      const input = {
        userId: user1Id,
        documentId,
      };

      const sessionId = await chatSessionUseCase.createChatSession(input);

      // ユーザー2が削除しようとするとエラー
      await expect(
        chatSessionUseCase.deleteChatSession({ sessionId, requesterId: user2Id }),
      ).rejects.toThrow(ChatSessionPermissionDeniedError);
    });

    test("他のユーザーが所有するドキュメントで対話セッション作成するとエラーになる", async () => {
      // 準備
      const owner = await userUseCase.upsertUser({
        id: "owner-user",
        name: "ドキュメント所有者",
        roles: ["expert"],
      });

      const otherUser = await userUseCase.upsertUser({
        id: "other-user",
        name: "他のユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: owner,
        tempLocalFilePath: testFilePath,
        title: "所有者のドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 他のユーザーがセッション作成しようとするとエラー
      const input = {
        userId: otherUser,
        documentId,
      };

      await expect(chatSessionUseCase.createChatSession(input)).rejects.toThrow(
        ChatSessionPermissionDeniedError,
      );
    });

    test("getOrCreateChatSession で既存のセッションがない場合は新規作成される", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "new-session-test-user",
        name: "新規セッションテストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "新規セッションテストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション取得または作成
      const input = {
        userId,
        documentId,
      };

      const sessionId = await chatSessionUseCase.getOrCreateChatSession(input);

      expect(sessionId).toBeDefined();
      expect(typeof sessionId).toBe("string");
      expect(sessionId.length).toBeGreaterThan(0);

      // セッションが作成されていることを確認
      const sessions = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe(sessionId);
    });

    test("getOrCreateChatSession で既存のセッションがある場合は最新のものが返される", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "existing-session-test-user",
        name: "既存セッションテストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "既存セッションテストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      const input = {
        userId,
        documentId,
      };

      // 最初のセッション作成
      const firstSessionId = await chatSessionUseCase.createChatSession(input);

      // 少し待って2番目のセッション作成
      await new Promise((resolve) => setTimeout(resolve, 10));
      const secondSessionId = await chatSessionUseCase.createChatSession(input);

      // getOrCreateChatSession で最新のセッションが返されることを確認
      const retrievedSessionId = await chatSessionUseCase.getOrCreateChatSession(input);

      expect(retrievedSessionId).toBe(secondSessionId);
      expect(retrievedSessionId).not.toBe(firstSessionId);

      // 2つのセッションが存在することを確認
      const sessions = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(sessions).toHaveLength(2);
    });

    test("getOrCreateChatSession で存在しないユーザーの場合はエラーになる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-4",
        name: "テストユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 存在しないユーザーIDで対話セッション取得または作成
      const input = {
        userId: "non-existent-user-id",
        documentId,
      };

      await expect(chatSessionUseCase.getOrCreateChatSession(input)).rejects.toThrow(
        UserNotFoundError,
      );
    });

    test("getOrCreateChatSession で存在しないドキュメントの場合はエラーになる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "test-user-5",
        name: "テストユーザー",
        roles: ["expert"],
      });

      // 存在しないドキュメントIDで対話セッション取得または作成
      const input = {
        userId,
        documentId: "non-existent-document-id",
      };

      await expect(chatSessionUseCase.getOrCreateChatSession(input)).rejects.toThrow(
        DocumentNotFoundError,
      );
    });
  });
});
