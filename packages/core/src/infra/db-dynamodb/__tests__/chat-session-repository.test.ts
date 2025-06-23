import type { AsyncLocalStorageTransactionManager } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatSessionId, ChatSessionModel } from "../../../domain/chat/index.js";
import { DocumentId } from "../../../domain/document/index.js";
import { UserId } from "../../../domain/user/index.js";
import { DynamoDBChatSessionRepository } from "../chat-session-repository.js";
import { clearTable, createDynamoDBTxManager, getTestTableName } from "./test-config.js";

describe("DynamoDB.ChatSession", () => {
  let chatSessionRepository: DynamoDBChatSessionRepository;
  let manager: AsyncLocalStorageTransactionManager<DynamoDBTransaction>;
  const tableName = getTestTableName("chatSessions");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const { txManager, docClient } = await createDynamoDBTxManager();
    manager = txManager;
    chatSessionRepository = new DynamoDBChatSessionRepository(txManager, tableName);

    // テーブルをクリア（テスト間のデータ分離）
    await clearTable(docClient, tableName, { hashKey: "userId", sortKey: "SK" });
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, session);
      });

      // 保存されたセッションを取得して確認
      const savedSession = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findById(tx, ChatSessionId.fromString("test-session-1"));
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, session);
      });

      // セッションを取得
      const retrievedSession = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findById(tx, ChatSessionId.fromString("test-session-2"));
      });

      expect(retrievedSession).toEqual(session);
    });

    test("findById で存在しないセッションを取得するとnullが返される", async () => {
      const result = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findById(
          tx,
          ChatSessionId.fromString("non-existent-session"),
        );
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session2 = ChatSessionModel.fromObject({
        id: "session-2",
        userId: user1,
        documentId: doc1,
        deleted: false,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session3 = ChatSessionModel.fromObject({
        id: "session-3",
        userId: user1,
        documentId: doc2,
        deleted: false,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 複数セッションを保存
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, session1);
        await chatSessionRepository.save(tx, session2);
        await chatSessionRepository.save(tx, session3);
      });

      // user1とdoc1のセッション一覧を取得
      const userDocSessions = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findByUserIdAndDocumentId(tx, user1, doc1);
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session2 = ChatSessionModel.fromObject({
        id: "summary-session-2",
        userId: user1,
        documentId: DocumentId.fromString("doc-2"),
        deleted: false,
        lastUpdatedAt: now,
        createdAt: now,
      });

      const session3 = ChatSessionModel.fromObject({
        id: "summary-session-3",
        userId: user2,
        documentId: DocumentId.fromString("doc-3"),
        deleted: false,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 複数セッションを保存
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, session1);
        await chatSessionRepository.save(tx, session2);
        await chatSessionRepository.save(tx, session3);
      });

      // user1のセッション概要一覧を取得
      const user1Summaries = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findSummariesByUserId(tx, user1);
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      // セッションを保存
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, session);
      });

      // 保存確認
      const savedSession = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findById(tx, ChatSessionId.fromString("delete-session"));
      });
      expect(savedSession).not.toBeNull();

      // セッションを削除
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.delete(tx, ChatSessionId.fromString("delete-session"));
      });

      // 削除確認
      const deletedSession = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findById(tx, ChatSessionId.fromString("delete-session"));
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
        lastUpdatedAt: now,
        createdAt: now,
      });

      const deletedSession = ChatSessionModel.fromObject({
        id: "deleted-session",
        userId: user1,
        documentId: doc1,
        deleted: true,
        lastUpdatedAt: now,
        createdAt: now,
      });

      // 両方のセッションを保存
      await manager.executeInTx(async (tx) => {
        await chatSessionRepository.save(tx, activeSession);
        await chatSessionRepository.save(tx, deletedSession);
      });

      // ユーザーとドキュメントのセッション検索（削除されたものは含まれない）
      const userDocSessions = await manager.executeInTx(async (tx) => {
        return await chatSessionRepository.findByUserIdAndDocumentId(tx, user1, doc1);
      });

      expect(userDocSessions).toHaveLength(1);
      expect(userDocSessions[0].id as string).toBe("active-session");
    });
  });
});
