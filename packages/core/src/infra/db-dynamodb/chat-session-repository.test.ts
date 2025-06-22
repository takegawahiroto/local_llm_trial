import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatSessionId, ChatSessionModel } from "../../domain/chat";
import { DocumentId } from "../../domain/document";
import { UserId } from "../../domain/user";
import { DynamoDBChatSessionRepository } from "./chat-session-repository";
import { createTestDynamoDBClient, getTestTableName, TestTransactionAdapter } from "./test-config";

describe("DynamoDB.ChatSession", () => {
  let chatSessionRepository: DynamoDBChatSessionRepository;
  let txAdapter: TestTransactionAdapter;
  const tableName = getTestTableName("chat-sessions");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const client = createTestDynamoDBClient();
    txAdapter = new TestTransactionAdapter(client);
    chatSessionRepository = new DynamoDBChatSessionRepository(txAdapter, tableName);

    // テーブルをクリア（テスト間のデータ分離）
    try {
      const { ScanCommand, BatchWriteCommand } = await import("@aws-sdk/lib-dynamodb");

      const response = await client.send(
        new ScanCommand({
          TableName: tableName,
        }),
      );

      if (response.Items && response.Items.length > 0) {
        const deleteRequests = response.Items.map((item) => ({
          DeleteRequest: {
            Key: {
              userId: item.userId,
              SK: item.SK,
            },
          },
        }));

        // 25件ずつバッチ削除
        for (let i = 0; i < deleteRequests.length; i += 25) {
          const batch = deleteRequests.slice(i, i + 25);
          await client.send(
            new BatchWriteCommand({
              RequestItems: {
                [tableName]: batch,
              },
            }),
          );
        }
      }
    } catch (error) {
      console.warn("テーブルクリアに失敗しました:", error);
    }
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

      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await chatSessionRepository.save(handle, session);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 保存されたセッションを取得して確認
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const savedSession = await chatSessionRepository.findById(
        getHandle,
        ChatSessionId.fromString("test-session-1"),
      );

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatSessionRepository.save(saveHandle, session);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // セッションを取得
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const retrievedSession = await chatSessionRepository.findById(
        getHandle,
        ChatSessionId.fromString("test-session-2"),
      );

      expect(retrievedSession).toEqual(session);
    });

    test("findById で存在しないセッションを取得するとnullが返される", async () => {
      const tx = txAdapter.begin();
      const handle = txAdapter.toHandle(tx);
      const result = await chatSessionRepository.findById(
        handle,
        ChatSessionId.fromString("non-existent-session"),
      );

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatSessionRepository.save(saveHandle, session1);
        await chatSessionRepository.save(saveHandle, session2);
        await chatSessionRepository.save(saveHandle, session3);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // user1とdoc1のセッション一覧を取得
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const userDocSessions = await chatSessionRepository.findByUserIdAndDocumentId(
        listHandle,
        user1,
        doc1,
      );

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatSessionRepository.save(saveHandle, session1);
        await chatSessionRepository.save(saveHandle, session2);
        await chatSessionRepository.save(saveHandle, session3);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // user1のセッション概要一覧を取得
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const user1Summaries = await chatSessionRepository.findSummariesByUserId(listHandle, user1);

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatSessionRepository.save(saveHandle, session);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // 保存確認
      const checkTx = txAdapter.begin();
      const checkHandle = txAdapter.toHandle(checkTx);
      const savedSession = await chatSessionRepository.findById(
        checkHandle,
        ChatSessionId.fromString("delete-session"),
      );
      expect(savedSession).not.toBeNull();

      // セッションを削除
      const deleteTx = txAdapter.begin();
      try {
        const deleteHandle = txAdapter.toHandle(deleteTx);
        await chatSessionRepository.delete(deleteHandle, ChatSessionId.fromString("delete-session"));
        await deleteTx.commit();
      } catch (error) {
        await deleteTx.rollback();
        throw error;
      }

      // 削除確認
      const verifyTx = txAdapter.begin();
      const verifyHandle = txAdapter.toHandle(verifyTx);
      const deletedSession = await chatSessionRepository.findById(
        verifyHandle,
        ChatSessionId.fromString("delete-session"),
      );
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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatSessionRepository.save(saveHandle, activeSession);
        await chatSessionRepository.save(saveHandle, deletedSession);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // ユーザーとドキュメントのセッション検索（削除されたものは含まれない）
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const userDocSessions = await chatSessionRepository.findByUserIdAndDocumentId(
        listHandle,
        user1,
        doc1,
      );

      expect(userDocSessions).toHaveLength(1);
      expect(userDocSessions[0].id as string).toBe("active-session");
    });
  });
});
