import type { TransactionAdapter, TransactionManager } from "@pkshatechnology/ags-swe-shared";
import type { DrizzlePgTransaction } from "@pkshatechnology/ags-swe-shared/transaction/drizzle-pg";
import { beforeEach, describe, expect, it } from "vitest";
import { UserId, UserModel } from "../../domain/user/model.js";
import { users } from "./schema.js";
import { createTestTransaction } from "./test-utils.js";
import { DrizzleUserRepository } from "./user.js";

describe("DrizzleUserRepository", () => {
  let manager: TransactionManager;
  let adapter: TransactionAdapter<DrizzlePgTransaction>;
  let repository: DrizzleUserRepository;

  beforeEach(async () => {
    const { transactionAdapter, transactionManager } = await createTestTransaction();
    manager = transactionManager;
    adapter = transactionAdapter;
    repository = new DrizzleUserRepository(transactionAdapter);
  });

  describe("getUserById", () => {
    it("指定されたIDのユーザーを取得できる", async () => {
      // Arrange
      const testUserId = "test-user-id";
      const testUser = {
        id: testUserId,
        name: "Test User",
        department: "Engineering",
        icon: "base64-encoded-icon",
        roles: ["admin", "user"],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      await manager.executeInTx(async (tx) => {
        await adapter.toNative(tx).insert(users).values(testUser);
      });

      // Act
      const userId = UserId.fromString(testUserId);
      const result = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, userId);
      });

      // Assert
      expect(result).toBeDefined();
      expect(result?.id).toBe(testUserId);
      expect(result?.name).toBe("Test User");
      expect(result?.department).toBe("Engineering");
      expect(result?.icon).toBe("base64-encoded-icon");
      expect(result?.roles).toEqual(["admin", "user"]);
    });

    it("存在しないIDの場合nullを返す", async () => {
      // Act
      const userId = UserId.fromString("non-existent-id");
      const result = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, userId);
      });

      // Assert
      expect(result).toBeNull();
    });

    it("nameやdepartmentがnullの場合undefinedに変換される", async () => {
      // Arrange
      const testUserId = "test-user-minimal";
      const testUser = {
        id: testUserId,
        name: null,
        department: null,
        icon: null,
        roles: ["default"],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      await manager.executeInTx(async (tx) => {
        await adapter.toNative(tx).insert(users).values(testUser);
      });

      // Act
      const userId = UserId.fromString(testUserId);
      const result = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, userId);
      });

      // Assert
      expect(result).toBeDefined();
      expect(result?.id).toBe(testUserId);
      expect(result?.name).toBeUndefined();
      expect(result?.department).toBeUndefined();
      expect(result?.icon).toBeUndefined();
      expect(result?.roles).toEqual(["default"]);
    });
  });

  describe("listUsers", () => {
    it("全ユーザーのIDリストを取得できる", async () => {
      // Arrange
      const testUsers = [
        {
          id: "user1",
          name: "Test User 1",
          department: "Engineering",
          roles: ["admin"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "user2",
          name: "Test User 2",
          department: "Sales",
          roles: ["user"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      await manager.executeInTx(async (tx) => {
        await adapter.toNative(tx).insert(users).values(testUsers);
      });

      // Act
      const result = await manager.executeInTx(async (tx) => {
        return repository.listUsers(tx);
      });

      // Assert
      expect(result).toHaveLength(2);
      expect(result).toContain("user1");
      expect(result).toContain("user2");
    });

    it("ユーザーが存在しない場合は空配列を返す", async () => {
      // Act
      const result = await manager.executeInTx(async (tx) => {
        return repository.listUsers(tx);
      });

      // Assert
      expect(result).toEqual([]);
    });
  });

  describe("saveUser", () => {
    it("新しいユーザーを作成できる", async () => {
      // Arrange
      const testUser = UserModel.create({
        name: "New User",
        department: "Engineering",
        icon: "base64-icon",
        roles: ["admin", "user"],
      });

      // Act
      await manager.executeInTx(async (tx) => {
        await repository.saveUser(tx, testUser);
      });

      // Assert
      const savedUser = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, testUser.id);
      });

      expect(savedUser).toBeDefined();
      expect(savedUser?.id).toBe(testUser.id);
      expect(savedUser?.name).toBe("New User");
      expect(savedUser?.department).toBe("Engineering");
      expect(savedUser?.icon).toBe("base64-icon");
      expect(savedUser?.roles).toEqual(["admin", "user"]);
    });

    it("既存ユーザーを更新できる", async () => {
      // Arrange
      const originalUser = {
        id: "existing-user",
        name: "Original Name",
        department: "Original Department",
        icon: "original-icon",
        roles: ["user"],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      await manager.executeInTx(async (tx) => {
        await adapter.toNative(tx).insert(users).values(originalUser);
      });

      const updatedUser = UserModel.fromObject({
        id: "existing-user",
        name: "Updated Name",
        department: "Updated Department",
        icon: "updated-icon",
        roles: ["admin"],
      });

      // Act
      await manager.executeInTx(async (tx) => {
        await repository.saveUser(tx, updatedUser);
      });

      // Assert
      const savedUser = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, UserId.fromString("existing-user"));
      });

      expect(savedUser).toBeDefined();
      expect(savedUser?.name).toBe("Updated Name");
      expect(savedUser?.department).toBe("Updated Department");
      expect(savedUser?.icon).toBe("updated-icon");
      expect(savedUser?.roles).toEqual(["admin"]);
    });

    it("最小限の情報でユーザーを作成できる", async () => {
      // Arrange
      const testUser = UserModel.fromObject({
        id: "minimal-user",
      });

      // Act
      await manager.executeInTx(async (tx) => {
        await repository.saveUser(tx, testUser);
      });

      // Assert
      const savedUser = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, testUser.id);
      });

      expect(savedUser).toBeDefined();
      expect(savedUser?.id).toBe("minimal-user");
      expect(savedUser?.name).toBeUndefined();
      expect(savedUser?.department).toBeUndefined();
      expect(savedUser?.icon).toBeUndefined();
      expect(savedUser?.roles).toEqual(["default"]);
    });
  });

  describe("deleteUser", () => {
    it("既存ユーザーを削除できる", async () => {
      // Arrange
      const testUser = {
        id: "delete-target",
        name: "Delete Target",
        department: "Engineering",
        roles: ["user"],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      await manager.executeInTx(async (tx) => {
        await adapter.toNative(tx).insert(users).values(testUser);
      });

      const userId = UserId.fromString("delete-target");

      // 削除前に存在することを確認
      const userBeforeDelete = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, userId);
      });
      expect(userBeforeDelete).toBeDefined();

      // Act
      await manager.executeInTx(async (tx) => {
        await repository.deleteUser(tx, userId);
      });

      // Assert
      const userAfterDelete = await manager.executeInTx(async (tx) => {
        return repository.getUserById(tx, userId);
      });
      expect(userAfterDelete).toBeNull();
    });

    it("存在しないユーザーを削除してもエラーにならない", async () => {
      // Arrange
      const userId = UserId.fromString("non-existent-user");

      // Act & Assert - エラーが発生しないことを確認
      await expect(
        manager.executeInTx(async (tx) => {
          return repository.deleteUser(tx, userId);
        }),
      ).resolves.not.toThrow();
    });
  });
});
