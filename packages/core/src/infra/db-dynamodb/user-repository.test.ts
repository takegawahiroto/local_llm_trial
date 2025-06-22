import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { UserId, UserModel } from "../../domain/user";
import { createTestDynamoDBClient, getTestTableName, TestTransactionAdapter } from "./test-config";
import { DynamoDBUserRepository } from "./user-repository";

describe("DynamoDB.Infra", () => {
  let userRepository: DynamoDBUserRepository;
  let txAdapter: TestTransactionAdapter;
  const tableName = getTestTableName("users");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const client = createTestDynamoDBClient();
    txAdapter = new TestTransactionAdapter(client);
    userRepository = new DynamoDBUserRepository(txAdapter, tableName);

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

  describe("DynamoDBUserRepository", () => {
    test("saveUser でユーザーを保存できる", async () => {
      const user = UserModel.fromObject({
        id: "test-user-1",
        name: "テストユーザー",
        roles: ["admin"],
        department: "開発部",
      });

      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await userRepository.saveUser(handle, user);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 保存されたユーザーを取得して確認
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const savedUser = await userRepository.getUserById(getHandle, UserId.fromString("test-user-1"));

      expect(savedUser).toEqual(user);
    });

    test("getUserById で存在するユーザーを取得できる", async () => {
      const user = UserModel.fromObject({
        id: "test-user-2",
        name: "取得テストユーザー",
        roles: ["user"],
        department: "営業部",
      });

      // ユーザーを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await userRepository.saveUser(saveHandle, user);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // ユーザーを取得
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const retrievedUser = await userRepository.getUserById(
        getHandle,
        UserId.fromString("test-user-2"),
      );

      expect(retrievedUser).toEqual(user);
    });

    test("getUserById で存在しないユーザーを取得するとnullが返される", async () => {
      const tx = txAdapter.begin();
      const handle = txAdapter.toHandle(tx);
      const result = await userRepository.getUserById(handle, UserId.fromString("non-existent-user"));

      expect(result).toBeNull();
    });

    test("listUsers で全ユーザーのIDリストを取得できる", async () => {
      const user1 = UserModel.fromObject({
        id: "list-test-user-1",
        name: "リストテストユーザー1",
        roles: ["admin"],
      });

      const user2 = UserModel.fromObject({
        id: "list-test-user-2",
        name: "リストテストユーザー2",
        roles: ["user"],
      });

      // 複数ユーザーを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await userRepository.saveUser(saveHandle, user1);
        await userRepository.saveUser(saveHandle, user2);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // ユーザーリストを取得
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const userIds = await userRepository.listUsers(listHandle);

      expect(userIds).toHaveLength(2);
      expect(userIds.map((id) => id as string)).toContain("list-test-user-1");
      expect(userIds.map((id) => id as string)).toContain("list-test-user-2");
    });

    test("deleteUser でユーザーを削除できる", async () => {
      const user = UserModel.fromObject({
        id: "delete-test-user",
        name: "削除テストユーザー",
        roles: ["user"],
      });

      // ユーザーを保存
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await userRepository.saveUser(saveHandle, user);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // 保存確認
      const checkTx = txAdapter.begin();
      const checkHandle = txAdapter.toHandle(checkTx);
      const savedUser = await userRepository.getUserById(
        checkHandle,
        UserId.fromString("delete-test-user"),
      );
      expect(savedUser).not.toBeNull();

      // ユーザーを削除
      const deleteTx = txAdapter.begin();
      try {
        const deleteHandle = txAdapter.toHandle(deleteTx);
        await userRepository.deleteUser(deleteHandle, UserId.fromString("delete-test-user"));
        await deleteTx.commit();
      } catch (error) {
        await deleteTx.rollback();
        throw error;
      }

      // 削除確認
      const verifyTx = txAdapter.begin();
      const verifyHandle = txAdapter.toHandle(verifyTx);
      const deletedUser = await userRepository.getUserById(
        verifyHandle,
        UserId.fromString("delete-test-user"),
      );
      expect(deletedUser).toBeNull();
    });

    test("最小限の項目でユーザーを保存・取得できる", async () => {
      const user = UserModel.fromObject({
        id: "minimal-user",
        roles: ["default"],
      });

      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await userRepository.saveUser(saveHandle, user);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const retrievedUser = await userRepository.getUserById(
        getHandle,
        UserId.fromString("minimal-user"),
      );

      expect(retrievedUser).toEqual(user);
    });

    test("複数の操作をトランザクション内で実行できる", async () => {
      const user1 = UserModel.fromObject({
        id: "tx-test-user-1",
        name: "トランザクションテストユーザー1",
        roles: ["admin"],
      });

      const user2 = UserModel.fromObject({
        id: "tx-test-user-2",
        name: "トランザクションテストユーザー2",
        roles: ["user"],
      });

      // 複数の操作を1つのトランザクションで実行
      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await userRepository.saveUser(handle, user1);
        await userRepository.saveUser(handle, user2);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 両方のユーザーが保存されていることを確認
      const getTx1 = txAdapter.begin();
      const getHandle1 = txAdapter.toHandle(getTx1);
      const savedUser1 = await userRepository.getUserById(
        getHandle1,
        UserId.fromString("tx-test-user-1"),
      );

      const getTx2 = txAdapter.begin();
      const getHandle2 = txAdapter.toHandle(getTx2);
      const savedUser2 = await userRepository.getUserById(
        getHandle2,
        UserId.fromString("tx-test-user-2"),
      );

      expect(savedUser1).toEqual(user1);
      expect(savedUser2).toEqual(user2);
    });
  });
});
