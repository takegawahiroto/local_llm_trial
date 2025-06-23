import type { AsyncLocalStorageTransactionManager } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ChatMessageModel, ChatSessionId } from "../../../domain/chat/index.js";
import { UserId } from "../../../domain/user/index.js";
import { DynamoDBChatMessageRepository } from "../chat-message-repository.js";
import { clearTable, createDynamoDBTxManager, getTestTableName } from "./test-config.js";

describe("DynamoDB.ChatMessage", () => {
  let chatMessageRepository: DynamoDBChatMessageRepository;
  let manager: AsyncLocalStorageTransactionManager<DynamoDBTransaction>;
  const tableName = getTestTableName("chatMessages");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const { txManager, docClient } = await createDynamoDBTxManager();
    manager = txManager;
    chatMessageRepository = new DynamoDBChatMessageRepository(txManager, tableName);

    // テーブルをクリア（テスト間のデータ分離）
    await clearTable(docClient, tableName, { hashKey: "sessionId", sortKey: "SK" });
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

      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.save(tx, message);
      });

      // 保存されたメッセージをセッション検索で確認
      const sessionMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, message.sessionId);
      });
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
      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.save(tx, message1);
        await chatMessageRepository.save(tx, message2);
        await chatMessageRepository.save(tx, message3);
      });

      // session-1のメッセージ一覧を取得
      const sessionMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, sessionId);
      });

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
      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.save(tx, message1);
        await chatMessageRepository.save(tx, message2);
        await chatMessageRepository.save(tx, message3);
      });

      // 保存確認
      const beforeDeleteMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, sessionId);
      });
      expect(beforeDeleteMessages).toHaveLength(2);

      // セッションのメッセージを削除
      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.deleteBySessionId(tx, sessionId);
      });

      // 削除確認
      const afterDeleteMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, sessionId);
      });
      expect(afterDeleteMessages).toHaveLength(0);

      // 他のセッションのメッセージは残っていることを確認
      const keepMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(
          tx,
          ChatSessionId.fromString("keep-session"),
        );
      });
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
      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.save(tx, humanMessage);
        await chatMessageRepository.save(tx, aiMessage);
      });

      // 両方のメッセージをセッション検索で取得
      const sessionMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, sessionId);
      });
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
      await manager.executeInTx(async (tx) => {
        await chatMessageRepository.save(tx, message1);
        await chatMessageRepository.save(tx, message2);
      });

      // 両方のメッセージが保存されていることを確認
      const savedMessages = await manager.executeInTx(async (tx) => {
        return await chatMessageRepository.findBySessionId(tx, sessionId);
      });

      expect(savedMessages).toHaveLength(2);
      expect(savedMessages.map((m) => m.id as string)).toContain("tx-message-1");
      expect(savedMessages.map((m) => m.id as string)).toContain("tx-message-2");
    });
  });
});
