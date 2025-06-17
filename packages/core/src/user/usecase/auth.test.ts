import { beforeEach, describe, expect, test } from "vitest";
import { sql } from "drizzle-orm";

import { DIContainer } from "@core/shared";
import { drizzlePgTransactionManager } from "@core/shared/transaction/drizzle-pg";
import { type UserUseCase, registerUserContext, userUseCaseProvider } from "..";
import { setupPgLiteDb } from "@core/test-shared";
import { UserAuthServiceImpl } from "../infra/auth-service";
import type { UserId } from "../domain/model";

describe("User Authentication Integration Test", () => {
  let userUseCase: UserUseCase;
  let container: DIContainer;
  let authService: UserAuthServiceImpl;

  beforeEach(async () => {
    container = new DIContainer();
    authService = new UserAuthServiceImpl();

    await setupPgLiteDb(container);
    registerUserContext(container, { db: { type: "drizzlePg" } });

    userUseCase = await container.resolve(userUseCaseProvider);
  });

  // Helper to insert user credentials directly using raw SQL
  const insertUserCredentials = async (userId: UserId, username: string, password: string) => {
    const hashedPassword = await authService.hashPassword(password);
    const txManager = await container.resolve(drizzlePgTransactionManager);

    await txManager.executeInTx(async (tx) => {
      const t = txManager.txAdapter.toNative(tx);
      await t.execute(sql`
        INSERT INTO user_credentials (id, user_id, username, hashed_password, created_at, updated_at) 
        VALUES (${crypto.randomUUID()}, ${userId}, ${username}, ${hashedPassword}, NOW(), NOW())
      `);
    });
  };

  describe("authenticateUser", () => {
    test("should authenticate user successfully with valid credentials", async () => {
      // Create user first
      const userId = await userUseCase.createUser({
        name: "Test User",
        roles: ["default"],
        department: "Test Department",
      });

      // Insert credentials
      const username = "testuser";
      const password = "password123";
      await insertUserCredentials(userId, username, password);

      // Test authentication
      const result = await userUseCase.authenticateUser(username, password);

      expect(result.isAuthenticated).toBe(true);
      expect(result.userId).toBe(userId);
      expect(result.errorCode).toBeUndefined();
    });

    test("should return false for invalid password", async () => {
      // Create user first
      const userId = await userUseCase.createUser({
        name: "Test User",
        roles: ["default"],
        department: "Test Department",
      });

      // Insert credentials
      const username = "testuser";
      const correctPassword = "password123";
      const wrongPassword = "wrongpassword";
      await insertUserCredentials(userId, username, correctPassword);

      // Test authentication with wrong password
      const result = await userUseCase.authenticateUser(username, wrongPassword);

      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
      expect(result.userId).toBeUndefined();
    });

    test("should return false for non-existent user", async () => {
      const result = await userUseCase.authenticateUser("nonexistent", "password123");

      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
      expect(result.userId).toBeUndefined();
    });

    test("should return false for empty username", async () => {
      const result = await userUseCase.authenticateUser("", "password123");

      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });

    test("should return false for empty password", async () => {
      const result = await userUseCase.authenticateUser("testuser", "");

      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });
  });
});
