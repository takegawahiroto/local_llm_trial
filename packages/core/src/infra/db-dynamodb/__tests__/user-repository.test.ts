import type { TransactionManager } from "@repo/shared";
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import { createDynamoDBTransactionManager, createRepositories } from "../../../deps.js";
import { UserId, UserModel } from "../../../domain/user/index.js";
import { createTestDynamoDBClient, setupTestDynamoDBTables } from "./dynamodb-test-setup.js";

describe("DynamoDB.Infra", () => {
  let repositories: Awaited<ReturnType<typeof createRepositories>>;
  let userRepo: Awaited<ReturnType<typeof createRepositories>>["userRepository"];
  let txManager: TransactionManager;

  beforeEach(async () => {
    const docClient = await createTestDynamoDBClient();
    const { tableNames, deleteTables } = await setupTestDynamoDBTables(docClient);
    onTestFinished(deleteTables);

    const { transactionAdapter, transactionManager } =
      await createDynamoDBTransactionManager(docClient);
    txManager = transactionManager;

    repositories = await createRepositories(transactionAdapter, tableNames);
    userRepo = repositories.userRepository;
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

      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user);
      });

      // 保存されたユーザーを取得して確認
      const savedUser = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("test-user-1"));
      });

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
      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user);
      });

      // ユーザーを取得
      const retrievedUser = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("test-user-2"));
      });

      expect(retrievedUser).toEqual(user);
    });

    test("getUserById で存在しないユーザーを取得するとnullが返される", async () => {
      const result = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("non-existent-user"));
      });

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
      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user1);
        await userRepo.saveUser(tx, user2);
      });

      // ユーザーリストを取得
      const userIds = await txManager.executeInTx(async (tx) => {
        return await userRepo.listUsers(tx);
      });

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
      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user);
      });

      // 保存確認
      const savedUser = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("delete-test-user"));
      });
      expect(savedUser).not.toBeNull();

      // ユーザーを削除
      await txManager.executeInTx(async (tx) => {
        await userRepo.deleteUser(tx, UserId.fromString("delete-test-user"));
      });

      // 削除確認
      const deletedUser = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("delete-test-user"));
      });
      expect(deletedUser).toBeNull();
    });

    test("最小限の項目でユーザーを保存・取得できる", async () => {
      const user = UserModel.fromObject({
        id: "minimal-user",
        roles: ["default"],
      });

      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user);
      });

      const retrievedUser = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("minimal-user"));
      });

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
      await txManager.executeInTx(async (tx) => {
        await userRepo.saveUser(tx, user1);
        await userRepo.saveUser(tx, user2);
      });

      // 両方のユーザーが保存されていることを確認
      const savedUser1 = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("tx-test-user-1"));
      });

      const savedUser2 = await txManager.executeInTx(async (tx) => {
        return await userRepo.getUserById(tx, UserId.fromString("tx-test-user-2"));
      });

      expect(savedUser1).toEqual(user1);
      expect(savedUser2).toEqual(user2);
    });
  });
});
