import type { TransactionManager } from "@repo/shared";
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import {
  ChatSessionId,
  ChatSessionModel,
  type ChatSessionRepository,
} from "../../../domain/chat/index.js";
import { DocumentId } from "../../../domain/document/index.js";
import { UserId } from "../../../domain/user/index.js";
import { setupDynamoDBTestContainer } from "./dynamodb-test-setup.js";

describe("DynamoDB.ChatSession", () => {
  let chatSessionRepo: ChatSessionRepository;
  let txManager: TransactionManager;

  beforeEach(async () => {
    const { container, deps, deleteTables } = await setupDynamoDBTestContainer();
    onTestFinished(deleteTables);

    txManager = await container.resolve(deps.transactionManager);
    chatSessionRepo = await container.resolve(deps.chatSessionRepository);
  });

  afterEach(() => {
    // クリーンアップ処理が必要ならここに追加
  });

  describe("DynamoDBChatSessionRepository", () => {
    test("save でチャットセッションを保存できる", async () => {
      const now = new Date();
      const session = ChatSessionModel.fromObject({
        id: "test-session-1",
        userId: UserId.fromString("user-1"),
        documentId: DocumentId.fromString("doc-1"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session);
      });

      // 保存されたセッションを取得して確認
      const savedSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("test-session-1"));
      });

      expect(savedSession).toEqual(session);
    });

    test("findById で存在するセッションを取得できる", async () => {
      const now = new Date();
      const session = ChatSessionModel.fromObject({
        id: "test-session-2",
        userId: UserId.fromString("user-2"),
        documentId: DocumentId.fromString("doc-2"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session);
      });

      // セッションを取得
      const retrievedSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("test-session-2"));
      });

      expect(retrievedSession).toEqual(session);
    });

    test("findById で存在しないセッションを取得するとnullが返される", async () => {
      const result = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("non-existent-session"));
      });

      expect(result).toBeNull();
    });

    test("findByUserIdAndDocumentId でユーザーとドキュメントのセッション一覧を取得できる", async () => {
      const now = new Date();
      const user1 = UserId.fromString("user-1");
      const doc1 = DocumentId.fromString("doc-1");
      const doc2 = DocumentId.fromString("doc-2");

      const session1 = ChatSessionModel.fromObject({
        id: "session-1",
        userId: user1,
        documentId: doc1,
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session2 = ChatSessionModel.fromObject({
        id: "session-2",
        userId: user1,
        documentId: doc1,
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session3 = ChatSessionModel.fromObject({
        id: "session-3",
        userId: user1,
        documentId: doc2,
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 複数セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session1);
        await chatSessionRepo.save(tx, session2);
        await chatSessionRepo.save(tx, session3);
      });

      // user1とdoc1のセッション一覧を取得
      const userDocSessions = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findByUserIdAndDocumentId(tx, user1, doc1);
      });

      expect(userDocSessions).toHaveLength(2);
      expect(userDocSessions.map((s) => s.id as string)).toContain("session-1");
      expect(userDocSessions.map((s) => s.id as string)).toContain("session-2");
    });

    test("findSummariesByUserId でユーザーのセッション概要一覧を取得できる", async () => {
      const now = new Date();
      const user1 = UserId.fromString("user-1");
      const user2 = UserId.fromString("user-2");

      const session1 = ChatSessionModel.fromObject({
        id: "summary-session-1",
        userId: user1,
        documentId: DocumentId.fromString("doc-1"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session2 = ChatSessionModel.fromObject({
        id: "summary-session-2",
        userId: user1,
        documentId: DocumentId.fromString("doc-2"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session3 = ChatSessionModel.fromObject({
        id: "summary-session-3",
        userId: user2,
        documentId: DocumentId.fromString("doc-3"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 複数セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session1);
        await chatSessionRepo.save(tx, session2);
        await chatSessionRepo.save(tx, session3);
      });

      // user1のセッション概要一覧を取得
      const user1Summaries = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findSummariesByUserId(tx, user1);
      });

      expect(user1Summaries).toHaveLength(2);
      expect(user1Summaries.map((s) => s.id)).toContain("summary-session-1");
      expect(user1Summaries.map((s) => s.id)).toContain("summary-session-2");
    });

    test("delete でセッションを削除できる", async () => {
      const now = new Date();
      const session = ChatSessionModel.fromObject({
        id: "delete-session",
        userId: UserId.fromString("user-delete"),
        documentId: DocumentId.fromString("doc-delete"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session);
      });

      // 保存確認
      const savedSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("delete-session"));
      });
      expect(savedSession).not.toBeNull();

      // セッションを削除
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.delete(tx, ChatSessionId.fromString("delete-session"));
      });

      // 削除確認
      const deletedSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("delete-session"));
      });
      expect(deletedSession).toBeNull();
    });

    test("削除されたセッションは検索結果に含まれない", async () => {
      const now = new Date();
      const user1 = UserId.fromString("user-1");
      const doc1 = DocumentId.fromString("doc-1");

      const activeSession = ChatSessionModel.fromObject({
        id: "active-session",
        userId: user1,
        documentId: doc1,
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const deletedSession = ChatSessionModel.fromObject({
        id: "deleted-session",
        userId: user1,
        documentId: doc1,
        deleted: true,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 両方のセッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, activeSession);
        await chatSessionRepo.save(tx, deletedSession);
      });

      // ユーザーとドキュメントのセッション検索（削除されたものは含まれない）
      const userDocSessions = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findByUserIdAndDocumentId(tx, user1, doc1);
      });

      expect(userDocSessions).toHaveLength(1);
      expect(userDocSessions[0].id as string).toBe("active-session");
    });

    test("updateStatus でセッションステータスを更新できる", async () => {
      const now = new Date();
      const session = ChatSessionModel.fromObject({
        id: "status-update-session",
        userId: UserId.fromString("user-status"),
        documentId: DocumentId.fromString("doc-status"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session);
      });

      // ステータスをPROCESSINGに更新
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.updateStatus(
          tx,
          ChatSessionId.fromString("status-update-session"),
          "PROCESSING",
        );
      });

      // 更新されたセッションを取得
      const updatedSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(
          tx,
          ChatSessionId.fromString("status-update-session"),
        );
      });

      expect(updatedSession).not.toBeNull();
      expect(updatedSession?.status).toBe("PROCESSING");
      expect(updatedSession?.lastStatusUpdated.getTime()).toBeGreaterThan(now.getTime());
      expect(updatedSession?.lastUpdatedAt.getTime()).toBeGreaterThan(now.getTime());
    });

    test("updateStatus でREADYからPROCESSINGに更新後、READYに戻せる", async () => {
      const now = new Date();
      const session = ChatSessionModel.fromObject({
        id: "status-cycle-session",
        userId: UserId.fromString("user-cycle"),
        documentId: DocumentId.fromString("doc-cycle"),
        deleted: false,
        status: "READY",
        lastStatusUpdated: now,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.save(tx, session);
      });

      // READY -> PROCESSING
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.updateStatus(
          tx,
          ChatSessionId.fromString("status-cycle-session"),
          "PROCESSING",
        );
      });

      const processingSession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("status-cycle-session"));
      });

      expect(processingSession?.status).toBe("PROCESSING");

      // PROCESSING -> READY
      await txManager.executeInTx(async (tx) => {
        await chatSessionRepo.updateStatus(
          tx,
          ChatSessionId.fromString("status-cycle-session"),
          "READY",
        );
      });

      const readySession = await txManager.executeInTx(async (tx) => {
        return await chatSessionRepo.findById(tx, ChatSessionId.fromString("status-cycle-session"));
      });

      expect(readySession?.status).toBe("READY");
      expect(readySession?.lastStatusUpdated.getTime()).toBeGreaterThan(
        processingSession?.lastStatusUpdated.getTime() ?? 0,
      );
    });
  });
});
