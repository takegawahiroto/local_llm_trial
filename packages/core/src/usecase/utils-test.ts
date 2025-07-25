import { expect, vi } from "vitest";
import { UserId, UserModel } from "../domain/user/index.js";

// 共通のテストデータ
export const testUser = UserModel.fromObject({
  id: UserId.fromString("user-123"),
  name: "Test User",
  department: "Engineering",
  roles: ["admin"],
});

// 共通のリポジトリモック
export const createMockTransactionManager = () => ({
  executeInTx: vi.fn(),
});

export const createMockUserRepository = () => ({
  getUserById: vi.fn(),
  deleteUser: vi.fn(),
  listUsers: vi.fn(),
  saveUser: vi.fn(),
});

// テスト用ヘルパー関数
export const expectZodValidationError = (error: unknown, expectedMessage: string) => {
  if (
    error instanceof Error &&
    error.cause &&
    typeof error.cause === "object" &&
    "issues" in error.cause
  ) {
    const zodError = error.cause as { issues: Array<{ message: string }> };
    expect(zodError.issues[0].message).toBe(expectedMessage);
  } else {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(new RegExp(expectedMessage));
  }
};

export const expectRepositoryError = (error: unknown, expectedMessage: string) => {
  expect(error).toBeInstanceOf(Error);
  const errorObj = error as Error;
  if (errorObj.cause && errorObj.cause instanceof Error) {
    expect(errorObj.cause.message).toBe(expectedMessage);
  } else {
    expect(errorObj.message).toMatch(new RegExp(expectedMessage));
  }
};
