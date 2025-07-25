import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserId } from "../domain/user/index.js";
import { type GetUserInput, getUser, type UpsertUserInput, upsertUser } from "./user.js";
import { createMockTransactionManager, createMockUserRepository } from "./utils-test.js";

describe("User usecase", () => {
  const deps = {
    transactionManager: createMockTransactionManager(),
    userRepository: createMockUserRepository(),
    iconGenerator: {
      generateIcon: vi.fn().mockResolvedValue("base64-icon"),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getUser", () => {
    it("ユーザーが存在する場合ユーザープロファイルを返す", async () => {
      // Arrange
      const input: GetUserInput = { userId: "user1" };
      const expectedUser = {
        id: "user1",
        name: "Test User",
        department: "Engineering",
        roles: ["developer"],
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));
      deps.userRepository.getUserById.mockResolvedValue(expectedUser);

      // Act
      const result = await getUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(expectedUser);
      expect(deps.transactionManager.executeInTx).toHaveBeenCalledTimes(1);
      expect(deps.userRepository.getUserById).toHaveBeenCalledWith({}, UserId.fromString("user1"));
    });

    it("ユーザーが存在しない場合nullを返す", async () => {
      // Arrange
      const input: GetUserInput = { userId: "nonexistent" };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));
      deps.userRepository.getUserById.mockResolvedValue(null);

      // Act
      const result = await getUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toBeNull();
    });

    it("userIdが空の場合バリデーションエラーを投げる", async () => {
      // Arrange
      const input: GetUserInput = { userId: "" };

      // Act & Assert
      await expect(
        getUser({
          input,
          ...deps,
        }),
      ).rejects.toThrow("Failed to get user");
    });

    it("リポジトリでエラーが発生した場合エラーを投げる", async () => {
      // Arrange
      const input: GetUserInput = { userId: "user1" };
      const error = new Error("Repository error");
      deps.transactionManager.executeInTx.mockImplementation(() => Promise.reject(error));

      // Act & Assert
      await expect(
        getUser({
          input,
          ...deps,
        }),
      ).rejects.toThrow("Repository error");
    });
  });

  describe("upsertUser", () => {
    it("ユーザーを作成・更新してuserIdを返す", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        name: "Test User",
        department: "Engineering",
        roles: ["developer"],
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.transactionManager.executeInTx).toHaveBeenCalledTimes(1);
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("最小限の入力（IDのみ）で動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalled();
    });

    it("nameのみを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        name: "Test User",
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("departmentのみを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        department: "Engineering",
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("rolesのみを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        roles: ["admin", "user"],
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("nameとdepartmentを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        name: "Test User",
        department: "Engineering",
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("nameとrolesを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        name: "Test User",
        roles: ["developer", "reviewer"],
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("departmentとrolesを指定した場合に動作する", async () => {
      // Arrange
      const input: UpsertUserInput = {
        id: "user1",
        department: "Marketing",
        roles: ["manager"],
      };
      deps.transactionManager.executeInTx.mockImplementation(async (callback) => callback({}));

      // Act
      const result = await upsertUser({
        input,
        ...deps,
      });

      // Assert
      expect(result).toEqual(UserId.fromString("user1"));
      expect(deps.userRepository.saveUser).toHaveBeenCalledWith({}, expect.any(Object));
    });

    it("idが空の場合バリデーションエラーを投げる", async () => {
      // Arrange
      const input: UpsertUserInput = { id: "" };

      // Act & Assert
      await expect(
        upsertUser({
          input,
          ...deps,
        }),
      ).rejects.toThrow("Failed to update user");
    });

    it("リポジトリでエラーが発生した場合エラーを投げる", async () => {
      // Arrange
      const input: UpsertUserInput = { id: "user1" };
      const error = new Error("Repository error");
      deps.transactionManager.executeInTx.mockImplementation(() => Promise.reject(error));

      // Act & Assert
      await expect(
        upsertUser({
          input,
          ...deps,
        }),
      ).rejects.toThrow("Failed to update user");
    });
  });
});
