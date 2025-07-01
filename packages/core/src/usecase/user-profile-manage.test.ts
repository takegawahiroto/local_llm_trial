import { beforeEach, describe, expect, test } from "vitest";
import { setupDbAndContainer } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("User.UseCase", () => {
  let userUseCase: UserProfileUseCase;

  beforeEach(async () => {
    const { tokens, container } = await setupDbAndContainer();

    userUseCase = await container.resolve(tokens.userProfileUseCase);
  });

  describe("UserUseCaseImpl", () => {
    test("createUser でユーザーを作成できる", async () => {
      const userProfile = {
        id: "test-user-id",
        name: "田中太郎",
        roles: ["expert"],
        department: "開発部",
      };

      const userId = await userUseCase.upsertUser(userProfile);

      expect(userId).toBeDefined();
      expect(typeof userId).toBe("string");
    });

    test("getUser で作成したユーザーを取得できる", async () => {
      const userProfile = {
        id: "test-user-id-2",
        name: "佐藤花子",
        roles: ["junior"],
        department: "営業部",
      };

      await userUseCase.upsertUser(userProfile);
      const retrievedUser = await userUseCase.getUser({ userId: userProfile.id });

      expect(retrievedUser).toEqual({
        id: userProfile.id,
        name: "佐藤花子",
        roles: ["junior"],
        department: "営業部",
      });
    });

    test("存在しないユーザーを取得するとnullが返される", async () => {
      const user = await userUseCase.getUser({ userId: "non-existent-id" });

      expect(user).toBeNull();
    });

    test("updateUser でユーザー情報を更新できる", async () => {
      // ユーザー作成
      const originalProfile = {
        id: "test-user-id-3",
        name: "山田一郎",
        roles: ["default"],
        department: "総務部",
      };

      await userUseCase.upsertUser(originalProfile);

      // ユーザー更新
      const updatedProfile = {
        id: originalProfile.id,
        name: "山田次郎",
        roles: ["admin"],
        department: "管理部",
      };

      await userUseCase.upsertUser(updatedProfile);

      // 更新結果確認
      const retrievedUser = await userUseCase.getUser({ userId: originalProfile.id });
      expect(retrievedUser).toEqual(updatedProfile);
    });

    test("listUsers で全ユーザーのIDリストを取得できる", async () => {
      // 複数ユーザーを作成
      await userUseCase.upsertUser({
        id: "user1",
        name: "ユーザー1",
        roles: ["expert"],
        department: "開発部",
      });

      await userUseCase.upsertUser({
        id: "user2",
        name: "ユーザー2",
        roles: ["junior"],
        department: "営業部",
      });

      const userIds = await userUseCase.listUsers();

      expect(userIds).toHaveLength(2);
      expect(userIds).toContain("user1");
      expect(userIds).toContain("user2");
    });

    test("deleteUser でユーザーを削除できる", async () => {
      // ユーザー作成
      const userProfile = {
        id: "test-user-id-4",
        name: "削除テストユーザー",
        roles: ["default"],
        department: "テスト部",
      };

      const _userId = await userUseCase.upsertUser(userProfile);

      // 作成確認
      const createdUser = await userUseCase.getUser({ userId: userProfile.id });
      expect(createdUser).not.toBeNull();

      // ユーザー削除
      await userUseCase.deleteUser({ userId: userProfile.id });

      // 削除確認
      const deletedUser = await userUseCase.getUser({ userId: userProfile.id });
      expect(deletedUser).toBeNull();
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
      await expect(userUseCase.upsertUser(nonExistentProfile)).resolves.not.toThrow();
    });
  });
});
