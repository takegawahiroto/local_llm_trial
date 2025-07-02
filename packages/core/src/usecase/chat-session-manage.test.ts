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

    test("updateChatSessionStatus でセッションステータスを更新できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "status-update-user",
        name: "ステータス更新ユーザー",
        roles: ["expert"],
      });

      const uploadInput: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "ステータス更新テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

      // 対話セッション作成
      const sessionId = await chatSessionUseCase.createChatSession({ userId, documentId });

      // セッション取得（初期状態確認）
      const initialSessions = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(initialSessions[0].status).toBe("READY");

      // ステータスをPROCESSINGに更新
      await chatSessionUseCase.updateChatSessionStatus({
        sessionId,
        status: "PROCESSING",
      });

      // 更新確認
      const updatedSessions = await chatSessionUseCase.getChatSessions({ userId, documentId });
      expect(updatedSessions[0].status).toBe("PROCESSING");
      expect(updatedSessions[0].lastStatusUpdated.getTime()).toBeGreaterThan(
        initialSessions[0].lastStatusUpdated.getTime(),
      );
    });

    test("存在しないセッションのステータスを更新してもエラーにならない（システム内部用）", async () => {
      // 存在しないセッションIDでステータス更新（システム内部用なのでエラーにならない）
      await expect(
        chatSessionUseCase.updateChatSessionStatus({
          sessionId: "non-existent-session-id",
          status: "PROCESSING",
        }),
      ).resolves.not.toThrow();
    });

    test("getUserActiveSessions でユーザーの有効セッション一覧を取得できる", async () => {
      // 準備
      const userId = await userUseCase.upsertUser({
        id: "active-sessions-user",
        name: "有効セッションテストユーザー",
        roles: ["expert"],
      });

      const uploadInput1: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "有効セッションテストドキュメント1",
      };

      const uploadInput2: UploadDocumentInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "有効セッションテストドキュメント2",
      };

      const documentId1 = await documentUploadUseCase.uploadDocument(uploadInput1);
      const documentId2 = await documentUploadUseCase.uploadDocument(uploadInput2);

      // 複数のセッション作成
      const sessionId1 = await chatSessionUseCase.createChatSession({
        userId,
        documentId: documentId1,
      });
      const sessionId2 = await chatSessionUseCase.createChatSession({
        userId,
        documentId: documentId2,
      });

      // 1つのセッションをPROCESSINGに変更
      await chatSessionUseCase.updateChatSessionStatus({
        sessionId: sessionId1,
        status: "PROCESSING",
      });

      // 有効セッション一覧を取得
      const activeSessions = await chatSessionUseCase.getUserActiveSessions({ userId });

      expect(activeSessions).toHaveLength(2);

      const processingSession = activeSessions.find((s) => s.id === sessionId1);
      const readySession = activeSessions.find((s) => s.id === sessionId2);

      expect(processingSession?.status).toBe("PROCESSING");
      expect(readySession?.status).toBe("READY");
    });

    test("getUserActiveSessions で存在しないユーザーの場合はエラーになる", async () => {
      await expect(
        chatSessionUseCase.getUserActiveSessions({ userId: "non-existent-user-id" }),
      ).rejects.toThrow(UserNotFoundError);
    });
  });
});
