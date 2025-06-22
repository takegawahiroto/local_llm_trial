import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatMessageModel, ChatSessionId } from "../../domain/chat";
import { UserId } from "../../domain/user";
import { DynamoDBChatMessageRepository } from "./chat-message-repository";
import { createTestDynamoDBClient, getTestTableName, TestTransactionAdapter } from "./test-config";

describe("DynamoDB.ChatMessage", () => {
  let chatMessageRepository: DynamoDBChatMessageRepository;
  let txAdapter: TestTransactionAdapter;
  const tableName = getTestTableName("chat-messages");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const client = createTestDynamoDBClient();
    txAdapter = new TestTransactionAdapter(client);
    chatMessageRepository = new DynamoDBChatMessageRepository(txAdapter, tableName);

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
              sessionId: item.sessionId,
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

  describe("DynamoDBChatMessageRepository", () => {
    test("save でチャットメッセージを保存できる", async () => {
      const now = new Date();
      const message = ChatMessageModel.fromObject({
        id: "test-message-1",
        sessionId: ChatSessionId.fromString("session-1"),
        userId: UserId.fromString("user-1"),
        sender: "HUMAN",
        content: "こんにちは",
        createdAt: now,
      });

      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await chatMessageRepository.save(handle, message);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 保存されたメッセージをセッション検索で確認
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const sessionMessages = await chatMessageRepository.findBySessionId(getHandle, message.sessionId);
      const savedMessage = sessionMessages.find((m) => m.id === message.id);

      expect(savedMessage).toEqual(message);
    });

    test("findBySessionId でセッションのメッセージ一覧を取得できる", async () => {
      const now = new Date();
      const sessionId = ChatSessionId.fromString("session-1");
      const userId = UserId.fromString("user-1");

      const message1 = ChatMessageModel.fromObject({
        id: "message-1",
        sessionId,
        userId,
        sender: "HUMAN",
        content: "質問があります",
        createdAt: new Date(now.getTime() - 1000),
      });

      const message2 = ChatMessageModel.fromObject({
        id: "message-2",
        sessionId,
        userId,
        sender: "AI",
        content: "何でもお聞きください",
        createdAt: now,
      });

      const message3 = ChatMessageModel.fromObject({
        id: "message-3",
        sessionId: ChatSessionId.fromString("session-2"),
        userId,
        sender: "HUMAN",
        content: "別のセッションのメッセージ",
        createdAt: now,
      });

      // 複数メッセージを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatMessageRepository.save(saveHandle, message1);
        await chatMessageRepository.save(saveHandle, message2);
        await chatMessageRepository.save(saveHandle, message3);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // session-1のメッセージ一覧を取得
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const sessionMessages = await chatMessageRepository.findBySessionId(listHandle, sessionId);

      expect(sessionMessages).toHaveLength(2);
      expect(sessionMessages.map((m) => m.id as string)).toContain("message-1");
      expect(sessionMessages.map((m) => m.id as string)).toContain("message-2");
    });

    test("deleteBySessionId でセッションの全メッセージを削除できる", async () => {
      const now = new Date();
      const sessionId = ChatSessionId.fromString("delete-session");
      const userId = UserId.fromString("user-delete");

      const message1 = ChatMessageModel.fromObject({
        id: "delete-message-1",
        sessionId,
        userId,
        sender: "HUMAN",
        content: "削除対象メッセージ1",
        createdAt: now,
      });

      const message2 = ChatMessageModel.fromObject({
        id: "delete-message-2",
        sessionId,
        userId,
        sender: "AI",
        content: "削除対象メッセージ2",
        createdAt: now,
      });

      const message3 = ChatMessageModel.fromObject({
        id: "keep-message",
        sessionId: ChatSessionId.fromString("keep-session"),
        userId,
        sender: "HUMAN",
        content: "保持されるメッセージ",
        createdAt: now,
      });

      // 複数メッセージを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatMessageRepository.save(saveHandle, message1);
        await chatMessageRepository.save(saveHandle, message2);
        await chatMessageRepository.save(saveHandle, message3);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // 保存確認
      const checkTx = txAdapter.begin();
      const checkHandle = txAdapter.toHandle(checkTx);
      const beforeDeleteMessages = await chatMessageRepository.findBySessionId(checkHandle, sessionId);
      expect(beforeDeleteMessages).toHaveLength(2);

      // セッションのメッセージを削除
      const deleteTx = txAdapter.begin();
      try {
        const deleteHandle = txAdapter.toHandle(deleteTx);
        await chatMessageRepository.deleteBySessionId(deleteHandle, sessionId);
        await deleteTx.commit();
      } catch (error) {
        await deleteTx.rollback();
        throw error;
      }

      // 削除確認
      const verifyTx = txAdapter.begin();
      const verifyHandle = txAdapter.toHandle(verifyTx);
      const afterDeleteMessages = await chatMessageRepository.findBySessionId(verifyHandle, sessionId);
      expect(afterDeleteMessages).toHaveLength(0);

      // 他のセッションのメッセージは残っていることを確認
      const keepTx = txAdapter.begin();
      const keepHandle = txAdapter.toHandle(keepTx);
      const keepMessages = await chatMessageRepository.findBySessionId(
        keepHandle,
        ChatSessionId.fromString("keep-session"),
      );
      expect(keepMessages).toHaveLength(1);
      expect(keepMessages[0].id).toBe("keep-message");
    });

    test("HUMAN と AI の両方のメッセージタイプを保存・取得できる", async () => {
      const now = new Date();
      const sessionId = ChatSessionId.fromString("mixed-session");
      const userId = UserId.fromString("user-mixed");

      const humanMessage = ChatMessageModel.fromObject({
        id: "human-message",
        sessionId,
        userId,
        sender: "HUMAN",
        content: "人間からのメッセージ",
        createdAt: now,
      });

      const aiMessage = ChatMessageModel.fromObject({
        id: "ai-message",
        sessionId,
        userId,
        sender: "AI",
        content: "AIからの返答",
        createdAt: now,
      });

      // 両方のメッセージを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await chatMessageRepository.save(saveHandle, humanMessage);
        await chatMessageRepository.save(saveHandle, aiMessage);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // 両方のメッセージをセッション検索で取得
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const sessionMessages = await chatMessageRepository.findBySessionId(getHandle, sessionId);
      const retrievedHuman = sessionMessages.find((m) => m.id === "human-message");
      const retrievedAI = sessionMessages.find((m) => m.id === "ai-message");

      expect(retrievedHuman).toEqual(humanMessage);
      expect(retrievedAI).toEqual(aiMessage);
      expect(retrievedHuman?.sender).toBe("HUMAN");
      expect(retrievedAI?.sender).toBe("AI");
    });

    test("複数の操作をトランザクション内で実行できる", async () => {
      const now = new Date();
      const sessionId = ChatSessionId.fromString("tx-session");
      const userId = UserId.fromString("tx-user");

      const message1 = ChatMessageModel.fromObject({
        id: "tx-message-1",
        sessionId,
        userId,
        sender: "HUMAN",
        content: "トランザクションテスト1",
        createdAt: now,
      });

      const message2 = ChatMessageModel.fromObject({
        id: "tx-message-2",
        sessionId,
        userId,
        sender: "AI",
        content: "トランザクションテスト2",
        createdAt: now,
      });

      // 複数の操作を1つのトランザクションで実行
      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await chatMessageRepository.save(handle, message1);
        await chatMessageRepository.save(handle, message2);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 両方のメッセージが保存されていることを確認
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const savedMessages = await chatMessageRepository.findBySessionId(getHandle, sessionId);

      expect(savedMessages).toHaveLength(2);
      expect(savedMessages.map((m) => m.id as string)).toContain("tx-message-1");
      expect(savedMessages.map((m) => m.id as string)).toContain("tx-message-2");
    });
  });
});
