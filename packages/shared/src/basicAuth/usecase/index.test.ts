import { beforeEach, describe, expect, test, vi } from "vitest";
import type { TransactionManager } from "../../";
import { FixedBasicAuthInfoRepository } from "../infra/fixed";
import type { PasswordPolicy } from "../domain";
import {
  BasicAuthUseCase,
  type BasicAuthUseCaseDeps,
  type PasswordHasher,
  argon2PasswordHasher,
  minimum8CharsPasswordPolicy,
} from "./index";

describe("BasicAuthUseCase", () => {
  let mockTxManager: TransactionManager;
  let fixedRepo: FixedBasicAuthInfoRepository;
  let useCase: BasicAuthUseCase;

  beforeEach(async () => {
    mockTxManager = {
      executeInTx: vi.fn(),
    };

    // 実際にargon2でパスワードをハッシュ化
    const testPassword = "testpass123";
    const anotherPassword = "anotherpass456";
    
    const { hashedPassword: hashedTest } = await argon2PasswordHasher.hashPassword(testPassword);
    const { hashedPassword: hashedAnother } = await argon2PasswordHasher.hashPassword(anotherPassword);

    const testUserAuthInfoList = [
      {
        userId: "user-123",
        username: "testuser",
        hashedPassword: hashedTest,
        salt: "",
      },
      {
        userId: "user-456",
        username: "anotheruser",
        hashedPassword: hashedAnother,
        salt: "",
      },
    ];

    fixedRepo = new FixedBasicAuthInfoRepository(testUserAuthInfoList);

    const deps: BasicAuthUseCaseDeps = {
      transactionManager: mockTxManager,
      basicAuthInfoRepo: fixedRepo,
      passwordPolicy: minimum8CharsPasswordPolicy,
      passwordHasher: argon2PasswordHasher,
    };

    useCase = new BasicAuthUseCase(deps);
  });

  describe("authenticateUser", () => {
    test("正常な認証が成功する", async () => {
      const username = "testuser";
      const password = "testpass123";

      vi.mocked(mockTxManager.executeInTx).mockImplementation(async (fn) => {
        return await fn(mockTxManager as any);
      });

      const result = await useCase.authenticateUser(username, password);

      expect(result).toEqual({
        isAuthenticated: true,
        userId: "user-123",
        username: "testuser",
      });
      expect(mockTxManager.executeInTx).toHaveBeenCalledTimes(1);
    });

    test("存在しないユーザーの場合は認証失敗", async () => {
      const username = "nonexistent";
      const password = "testpass123";

      vi.mocked(mockTxManager.executeInTx).mockImplementation(async (fn) => {
        return await fn(mockTxManager as any);
      });

      const result = await useCase.authenticateUser(username, password);

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("パスワードが間違っている場合は認証失敗", async () => {
      const username = "testuser";
      const password = "wrongpass";

      vi.mocked(mockTxManager.executeInTx).mockImplementation(async (fn) => {
        return await fn(mockTxManager as any);
      });

      const result = await useCase.authenticateUser(username, password);

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("例外が発生した場合は認証失敗", async () => {
      const username = "testuser";
      const password = "testpass";

      vi.mocked(mockTxManager.executeInTx).mockRejectedValue(new Error("DB error"));

      const result = await useCase.authenticateUser(username, password);

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    describe("キャッシュ機能", () => {
      let cachedUseCase: BasicAuthUseCase;

      beforeEach(async () => {
        // キャッシュ用のユースケースを別途作成
        const testPassword = "testpass123";
        const { hashedPassword } = await argon2PasswordHasher.hashPassword(testPassword);
        
        const cachedRepo = new FixedBasicAuthInfoRepository([
          {
            userId: "user-123",
            username: "testuser",
            hashedPassword,
            salt: "",
          },
        ]);

        const deps: BasicAuthUseCaseDeps = {
          transactionManager: mockTxManager,
          basicAuthInfoRepo: cachedRepo,
          passwordPolicy: minimum8CharsPasswordPolicy,
          passwordHasher: argon2PasswordHasher,
          config: {
            enableCache: true,
            cacheTtl: 10000,
            cacheMaxSize: 100,
          },
        };
        cachedUseCase = new BasicAuthUseCase(deps);
      });

      test("キャッシュが有効な場合、2回目の認証ではDBアクセスしない", async () => {
        const username = "testuser";
        const password = "testpass123";

        vi.mocked(mockTxManager.executeInTx).mockImplementation(async (fn) => {
          return await fn(mockTxManager as any);
        });

        // 1回目の認証
        await cachedUseCase.authenticateUser(username, password);
        expect(mockTxManager.executeInTx).toHaveBeenCalledTimes(1);

        // 2回目の認証
        await cachedUseCase.authenticateUser(username, password);
        expect(mockTxManager.executeInTx).toHaveBeenCalledTimes(1); // DBアクセスは1回のまま
      });
    });
  });

  describe("registerUserAuthInfo", () => {
    test("FixedRepositoryでは保存がサポートされていないためエラー", async () => {
      const userId = "user-789";
      const username = "newuser";
      const password = "newpass123";

      vi.mocked(mockTxManager.executeInTx).mockImplementation(async (fn) => {
        return await fn(mockTxManager as any);
      });

      await expect(useCase.registerUserAuthInfo(userId, username, password)).rejects.toThrow(
        "FixedBasicAuthInfoRepository does not support saving user auth info.",
      );
    });

    test("パスワードポリシーに違反する場合はエラー", async () => {
      const userId = "user-789";
      const username = "newuser";
      const password = "short"; // 8文字未満なのでminimum8CharsPasswordPolicyに違反

      await expect(useCase.registerUserAuthInfo(userId, username, password)).rejects.toThrow(
        "Password does not meet policy requirements.",
      );

      expect(mockTxManager.executeInTx).not.toHaveBeenCalled();
    });
  });

  describe("minimum8CharsPasswordPolicy", () => {
    test("8文字以上のパスワードは有効", async () => {
      const result = await minimum8CharsPasswordPolicy.verify("12345678");
      expect(result).toBe(true);
    });

    test("8文字未満のパスワードは無効", async () => {
      const result = await minimum8CharsPasswordPolicy.verify("1234567");
      expect(result).toBe(false);
    });

    test("説明が正しく設定されている", () => {
      expect(minimum8CharsPasswordPolicy.description).toBe(
        "パスワードは8文字以上である必要があります",
      );
    });
  });

  describe("argon2PasswordHasher", () => {
    test("パスワードが正しくハッシュ化される", async () => {
      const password = "testpassword";

      const result = await argon2PasswordHasher.hashPassword(password);

      expect(result.hashedPassword).toBeDefined();
      expect(typeof result.hashedPassword).toBe("string");
      expect(result.hashedPassword.length).toBeGreaterThan(0);
      expect(result.salt).toBe(""); // argon2では空文字列
    });

    test("パスワード検証が正しく動作する", async () => {
      const password = "testpassword";

      const { hashedPassword } = await argon2PasswordHasher.hashPassword(password);

      const isValidCorrect = await argon2PasswordHasher.verify(hashedPassword, "", password);
      const isValidWrong = await argon2PasswordHasher.verify(hashedPassword, "", "wrongpassword");

      expect(isValidCorrect).toBe(true);
      expect(isValidWrong).toBe(false);
    });
  });
});
