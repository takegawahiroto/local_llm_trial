import { DIContainer } from "@pkshatechnology/onion-shared";
import { beforeEach, describe, expect, test } from "vitest";

import { deps, providers } from "../deps";
import { setupPgLiteDb } from "./test-shared";
import type { UserProfileUseCase } from "./user-profile-manage";

describe("User.UseCase", () => {
  let userUseCase: UserProfileUseCase;
  let container: DIContainer;

  beforeEach(async () => {
    container = new DIContainer();
    await setupPgLiteDb(container);

    providers.usecases(container, {
      basicAuth: { enableCache: true },
    });

    userUseCase = await container.resolve(deps.UserProfileUseCase);
  });

  describe("UserUseCaseImpl", () => {
    test("createUser でユーザーを作成できる", async () => {
      const userProfile = {
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      };

      const userId = await userUseCase.createUser(userProfile);

      expect(userId).toBeDefined();
      expect(typeof userId).toBe("string");
    });

    test("getUser で作成したユーザーを取得できる", async () => {
      const userProfile = {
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
      const user = await userUseCase.getUser("non-existent-id");

      expect(user).toBeNull();
    });

    test("updateUser でユーザー情報を更新できる", async () => {
      // ユーザー作成
      const originalProfile = {
        name: "山田一郎",
        roles: ["default"],
        department: "総務部",
      };

      const userId = await userUseCase.createUser(originalProfile);

      // ユーザー更新
      const updatedProfile = {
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
      // ユーザー作成
      const userProfile = {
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
      const minimalProfile = {
        roles: ["default"],
      };

      const userId = await userUseCase.createUser(minimalProfile);
      const retrievedUser = await userUseCase.getUser(userId);

      expect(retrievedUser).toEqual({
        id: userId,
        roles: ["default"],
      });
    });

    test("部分的な項目でユーザーを作成できる", async () => {
      const partialProfile = {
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

    test("存在しないユーザーを更新しようとしても例外なく実行される", async () => {
      // 存在しないIDで更新プロファイルを作成
      const nonExistentProfile = {
        id: "non-existent-user-id",
        name: "存在しないユーザー",
        roles: ["default"],
        department: "テスト部",
      };

      // updateUserは現在の実装では存在チェックしないため、例外なく実行される
      await expect(userUseCase.updateUser(nonExistentProfile)).resolves.not.toThrow();
    });
  });
});
