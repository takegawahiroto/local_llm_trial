import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { UserId, type UserProfile, registerUserManagementModule } from "..";
import { DIContainer } from "../../shared";
import { registerDrizzlePgTransactionManager } from "../../shared/transaction/drizzle-pg";
import { users } from "../infra/drizzle-pg/schema";

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { pushSchema } = require("drizzle-kit/api");

describe("User.UseCase", () => {
  let container: DIContainer;
  let client: PGlite;

  beforeEach(async () => {
    client = new PGlite();
    const db = drizzle(client);

    // Drizzleスキーマから直接テーブル作成
    const schema = { users };
    const result = await pushSchema(schema, db);
    await result.apply();

    container = new DIContainer();
    registerDrizzlePgTransactionManager(container, db);
    registerUserManagementModule(container, { impl: { type: "drizzlePg" } });
  });

  afterEach(async () => {
    await client.close();
  });

  describe("UserUseCaseImpl", () => {
    test("createUser でユーザーを作成できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      const userProfile: Omit<UserProfile, "id"> = {
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      };

      const userId = await userUseCase.createUser(userProfile);

      expect(userId).toBeDefined();
      expect(typeof userId).toBe("string");
    });

    test("getUser で作成したユーザーを取得できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      const userProfile: Omit<UserProfile, "id"> = {
        name: "佐藤花子",
        roles: ["junior"],
        department: "営業部",
      };

      const userId = await userUseCase.createUser(userProfile);
      const retrievedUser = await userUseCase.getUser(userId);

      expect(retrievedUser).toEqual({
        id: userId,
        name: "佐藤花子",
        roles: ["junior"],
        department: "営業部",
      });
    });

    test("存在しないユーザーを取得するとnullが返される", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      const nonExistentUserId = UserId.fromString("non-existent-id");
      const user = await userUseCase.getUser(nonExistentUserId);

      expect(user).toBeNull();
    });

    test("updateUser でユーザー情報を更新できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      // ユーザー作成
      const originalProfile: Omit<UserProfile, "id"> = {
        name: "山田一郎",
        roles: ["default"],
        department: "総務部",
      };

      const userId = await userUseCase.createUser(originalProfile);

      // ユーザー更新
      const updatedProfile: UserProfile = {
        id: userId,
        name: "山田次郎",
        roles: ["admin"],
        department: "管理部",
      };

      await userUseCase.updateUser(updatedProfile);

      // 更新結果確認
      const retrievedUser = await userUseCase.getUser(userId);
      expect(retrievedUser).toEqual(updatedProfile);
    });

    test("listUsers で全ユーザーのIDリストを取得できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      // 複数ユーザーを作成
      const user1Id = await userUseCase.createUser({
        name: "ユーザー1",
        roles: ["expert"],
        department: "開発部",
      });

      const user2Id = await userUseCase.createUser({
        name: "ユーザー2",
        roles: ["junior"],
        department: "営業部",
      });

      const userIds = await userUseCase.listUsers();

      expect(userIds).toHaveLength(2);
      expect(userIds).toContain(user1Id);
      expect(userIds).toContain(user2Id);
    });

    test("deleteUser でユーザーを削除できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      // ユーザー作成
      const userProfile: Omit<UserProfile, "id"> = {
        name: "削除テストユーザー",
        roles: ["default"],
        department: "テスト部",
      };

      const userId = await userUseCase.createUser(userProfile);

      // 作成確認
      const createdUser = await userUseCase.getUser(userId);
      expect(createdUser).not.toBeNull();

      // ユーザー削除
      await userUseCase.deleteUser(userId);

      // 削除確認
      const deletedUser = await userUseCase.getUser(userId);
      expect(deletedUser).toBeNull();
    });

    test("オプション項目なしでユーザーを作成できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      const minimalProfile: Omit<UserProfile, "id"> = {
        roles: ["default"],
      };

      const userId = await userUseCase.createUser(minimalProfile);
      const retrievedUser = await userUseCase.getUser(userId);

      expect(retrievedUser).toEqual({
        id: userId,
        roles: ["default"], // デフォルト値
      });
    });

    test("部分的な項目でユーザーを作成できる", async () => {
      const { userUseCase: useCase } = await import("..");
      const userUseCase = await container.resolve(useCase.token);

      const partialProfile: Omit<UserProfile, "id"> = {
        roles: ["user"],
        name: "部分テストユーザー",
      };

      const userId = await userUseCase.createUser(partialProfile);
      const retrievedUser = await userUseCase.getUser(userId);

      expect(retrievedUser).toEqual({
        id: userId,
        name: "部分テストユーザー",
        roles: ["user"],
        department: undefined,
      });
    });
  });
});
