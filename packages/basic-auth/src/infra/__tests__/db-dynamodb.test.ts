import type { AsyncLocalStorageTransactionManager } from "@repo/shared";
import type { DynamoDBTransaction } from "@repo/shared/transaction/dynamodb";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { UserAuthInfo } from "../../domain/model.js";
import { DynamoDBBasicAuthInfoRepository } from "../db-dynamodb.js";
import { clearTable, createDynamoDBTxManager, getTestTableName } from "./test-config.js";

describe("DynamoDB.Infra (LocalStack Non-Transactional)", () => {
  let repository: DynamoDBBasicAuthInfoRepository;
  let manager: AsyncLocalStorageTransactionManager<DynamoDBTransaction>;
  const tableName = getTestTableName("basic-auth-users");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const { txManager, docClient } = await createDynamoDBTxManager();
    manager = txManager;
    repository = new DynamoDBBasicAuthInfoRepository(manager, tableName);

    // テーブルをクリア（テスト間のデータ分離）
    await clearTable(docClient, tableName, { hashKey: "PK", sortKey: "SK" });
  });

  afterEach(() => {
    // クリーンアップ処理が必要ならここに追加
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
  });
});
