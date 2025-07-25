import type { TransactionManager } from "@pkshatechnology/ags-swe-shared";
import { createDynamodbTransaction } from "@pkshatechnology/ags-swe-shared/transaction/dynamodb";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { UserAuthInfo } from "../types.ts";
import { basicAuthInfoTable, DynamoDBBasicAuthInfoRepository } from "./db-dynamodb.js";

describe("DynamoDB.Infra (LocalStack Non-Transactional)", () => {
  let repository: DynamoDBBasicAuthInfoRepository;
  let manager: TransactionManager;
  const tableName = "basic-auth-users";
  let deleteTables: () => Promise<void>;

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const { transactionManager, transactionAdapter, docClient } = await createDynamodbTransaction({
      endpoint: process.env.AWS_ENDPOINT_URL || "http://localhost:4566",
    });
    manager = transactionManager;
    repository = new DynamoDBBasicAuthInfoRepository(transactionAdapter, tableName);
    deleteTables = await basicAuthInfoTable.createTestTable(docClient, tableName);
  });

  afterEach(async () => {
    if (deleteTables) {
      await deleteTables();
    }
  });

  describe("DynamoDBBasicAuthInfoRepositoryNonTx", () => {
    test("saveUserAuthInfo でユーザー認証情報を保存できる", async () => {
      const userAuthInfo: UserAuthInfo = {
        userId: "test-user-1",
        username: "testuser1",
        hashedPassword: "hashedpass123",
        salt: "salt123",
      };

      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo);
      });

      // 保存されたユーザー認証情報をユーザー名で取得して確認
      const savedUserAuthInfo = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "testuser1");
      });

      expect(savedUserAuthInfo).toEqual(userAuthInfo);
    });

    test("getUserAuthInfoByUsername で存在するユーザーを取得できる", async () => {
      const userAuthInfo: UserAuthInfo = {
        userId: "test-user-2",
        username: "testuser2",
        hashedPassword: "hashedpass456",
        salt: "salt456",
      };

      // まず保存
      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo);
      });

      // 取得して確認
      const result = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "testuser2");
      });

      expect(result).toEqual(userAuthInfo);
    });

    test("getUserAuthInfoByUsername で存在しないユーザー名の場合nullを返す", async () => {
      const result = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "nonexistent");
      });

      expect(result).toBeNull();
    });

    test("同じユーザー名で複数回保存しようとすると失敗する（重複防止）", async () => {
      const userAuthInfo1: UserAuthInfo = {
        userId: "user-1",
        username: "duplicate-username", // 同じユーザー名
        hashedPassword: "pass1",
        salt: "salt1",
      };

      const userAuthInfo2: UserAuthInfo = {
        userId: "user-2",
        username: "duplicate-username", // 同じユーザー名
        hashedPassword: "pass2",
        salt: "salt2",
      };

      // 最初の保存は成功
      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo1);
      });

      // 同じユーザー名での2回目の保存は失敗するはず
      await expect(
        manager.executeInTx(async (tx) => {
          await repository.saveUserAuthInfo(tx, userAuthInfo2);
        }),
      ).rejects.toThrow();
    });

    test("複数のユーザーを保存・取得できる", async () => {
      const users: UserAuthInfo[] = [
        {
          userId: "user-1",
          username: "alice",
          hashedPassword: "hash1",
          salt: "salt1",
        },
        {
          userId: "user-2",
          username: "bob",
          hashedPassword: "hash2",
          salt: "salt2",
        },
        {
          userId: "user-3",
          username: "charlie",
          hashedPassword: "hash3",
          salt: "salt3",
        },
      ];

      // 全ユーザーを保存
      for (const user of users) {
        await manager.executeInTx(async (tx) => {
          await repository.saveUserAuthInfo(tx, user);
        });
      }

      // 全ユーザーを取得して確認
      for (const user of users) {
        const result = await manager.executeInTx(async (tx) => {
          return await repository.getUserAuthInfoByUsername(tx, user.username);
        });
        expect(result).toEqual(user);
      }
    });

    test("deleteUserAuthInfoByUsername で存在するユーザーを削除できる", async () => {
      const userAuthInfo: UserAuthInfo = {
        userId: "test-user-delete",
        username: "testuser-delete",
        hashedPassword: "hashedpass789",
        salt: "salt789",
      };

      // まず保存
      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo);
      });

      // 保存されていることを確認
      const savedUser = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "testuser-delete");
      });
      expect(savedUser).toEqual(userAuthInfo);

      // 削除
      await manager.executeInTx(async (tx) => {
        await repository.deleteUserAuthInfoByUsername(tx, "testuser-delete");
      });

      // 削除されていることを確認
      const deletedUser = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "testuser-delete");
      });
      expect(deletedUser).toBeNull();
    });

    test("deleteUserAuthInfoByUsername で存在しないユーザーを削除してもエラーにならない", async () => {
      // 存在しないユーザーの削除はエラーにならない（冪等性）
      await expect(
        manager.executeInTx(async (tx) => {
          await repository.deleteUserAuthInfoByUsername(tx, "nonexistent-user");
        }),
      ).resolves.not.toThrow();
    });

    test("deleteUserAuthInfoByUsername で削除後に同じユーザー名で新規作成できる", async () => {
      const userAuthInfo1: UserAuthInfo = {
        userId: "user-original",
        username: "reusable-username",
        hashedPassword: "original-pass",
        salt: "original-salt",
      };

      const userAuthInfo2: UserAuthInfo = {
        userId: "user-new",
        username: "reusable-username", // 同じユーザー名
        hashedPassword: "new-pass",
        salt: "new-salt",
      };

      // 最初のユーザーを保存
      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo1);
      });

      // 削除
      await manager.executeInTx(async (tx) => {
        await repository.deleteUserAuthInfoByUsername(tx, "reusable-username");
      });

      // 同じユーザー名で新しいユーザーを保存（エラーにならない）
      await manager.executeInTx(async (tx) => {
        await repository.saveUserAuthInfo(tx, userAuthInfo2);
      });

      // 新しいユーザー情報が取得できる
      const result = await manager.executeInTx(async (tx) => {
        return await repository.getUserAuthInfoByUsername(tx, "reusable-username");
      });
      expect(result).toEqual(userAuthInfo2);
    });
  });
});
