import { describe, it, expect, beforeEach } from "vitest";
import { UserAuthServiceImpl } from "./auth-service";
import type { UserAuthInfo } from "../usecase";
import type { UserId } from "../domain/model";

describe("UserAuthServiceImpl", () => {
  let authService: UserAuthServiceImpl;

  beforeEach(() => {
    authService = new UserAuthServiceImpl();
  });

  describe("authenticate", () => {
    it("should return false for empty username", async () => {
      const getUserAuthInfo = async () => null;
      
      const result = await authService.authenticate("", "password", getUserAuthInfo);
      
      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });

    it("should return false for empty password", async () => {
      const getUserAuthInfo = async () => null;
      
      const result = await authService.authenticate("username", "", getUserAuthInfo);
      
      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });

    it("should return false when user does not exist", async () => {
      const getUserAuthInfo = async () => null;
      
      const result = await authService.authenticate("nonexistent", "password", getUserAuthInfo);
      
      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });

    it("should return false for invalid password", async () => {
      const hashedPassword = await authService.hashPassword("correctpassword");
      const getUserAuthInfo = async (): Promise<UserAuthInfo> => ({
        userId: "user-123" as UserId,
        hashedPassword,
      });
      
      const result = await authService.authenticate("username", "wrongpassword", getUserAuthInfo);
      
      expect(result.isAuthenticated).toBe(false);
      expect(result.errorCode).toBe("INVALID_CREDENTIALS");
    });

    it("should return true for valid credentials", async () => {
      const password = "correctpassword";
      const hashedPassword = await authService.hashPassword(password);
      const getUserAuthInfo = async (): Promise<UserAuthInfo> => ({
        userId: "user-123" as UserId,
        hashedPassword,
      });
      
      const result = await authService.authenticate("username", password, getUserAuthInfo);
      
      expect(result.isAuthenticated).toBe(true);
      expect(result.userId).toBe("user-123");
      expect(result.errorCode).toBeUndefined();
    });

    it("should use cache on second authentication", async () => {
      const password = "correctpassword";
      const hashedPassword = await authService.hashPassword(password);
      let callCount = 0;
      
      const getUserAuthInfo = async (): Promise<UserAuthInfo> => {
        callCount++;
        return {
          userId: "user-123" as UserId,
          hashedPassword,
        };
      };
      
      // First authentication - should call getUserAuthInfo
      const result1 = await authService.authenticate("username", password, getUserAuthInfo);
      expect(result1.isAuthenticated).toBe(true);
      expect(callCount).toBe(1);
      
      // Second authentication - should use cache
      const result2 = await authService.authenticate("username", password, getUserAuthInfo);
      expect(result2.isAuthenticated).toBe(true);
      expect(callCount).toBe(1); // Should not increment
    });
  });

  describe("hashPassword", () => {
    it("should hash password correctly", async () => {
      const password = "testpassword";
      const hashedPassword = await authService.hashPassword(password);
      
      expect(hashedPassword).toBeDefined();
      expect(hashedPassword).not.toBe(password);
      expect(hashedPassword.length).toBeGreaterThan(0);
    });

    it("should generate different hashes for same password", async () => {
      const password = "testpassword";
      const hash1 = await authService.hashPassword(password);
      const hash2 = await authService.hashPassword(password);
      
      expect(hash1).not.toBe(hash2);
    });
  });
});