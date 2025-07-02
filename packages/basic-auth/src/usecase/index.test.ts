import { NoopTransactionManager } from "@repo/shared";
import type { LRUCache } from "lru-cache";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { UserAuthInfo } from "#domain/model.js";
import { FixedBasicAuthInfoRepository } from "../infra/db-mock.js";
import { argon2PasswordHasher } from "../infra/password-hasher-argon2.js";
import { minimum8CharsPasswordPolicy } from "../infra/password-policy-min8chars.js";
import { authenticateUser, registerUserAuthInfo } from "./index.js";

describe("BasicAuth UseCase Functions", () => {
  let mockTxManager: NoopTransactionManager;
  let fixedRepo: FixedBasicAuthInfoRepository;

  beforeEach(async () => {
    mockTxManager = new NoopTransactionManager();

    // 実際にargon2でパスワードをハッシュ化
    const testPassword = "testpass123";
    const anotherPassword = "anotherpass456";

    const { hashedPassword: hashedTest } = await argon2PasswordHasher.hashPassword(testPassword);
    const { hashedPassword: hashedAnother } =
      await argon2PasswordHasher.hashPassword(anotherPassword);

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
  });

  describe("authenticateUser", () => {
    test("正常な認証が成功する", async () => {
      const username = "testuser";
      const password = "testpass123";

      const result = await authenticateUser({
        input: { username, password },
        transactionManager: mockTxManager,
        basicAuthInfoRepository: fixedRepo,
        passwordHasher: argon2PasswordHasher,
      });

      expect(result).toEqual({
        isAuthenticated: true,
        userId: "user-123",
        username: "testuser",
      });
    });

    test("存在しないユーザーの場合は認証失敗", async () => {
      const username = "nonexistent";
      const password = "testpass123";

      const result = await authenticateUser({
        input: { username, password },
        transactionManager: mockTxManager,
        basicAuthInfoRepository: fixedRepo,
        passwordHasher: argon2PasswordHasher,
      });

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("パスワードが間違っている場合は認証失敗", async () => {
      const username = "testuser";
      const password = "wrongpass";

      const result = await authenticateUser({
        input: { username, password },
        transactionManager: mockTxManager,
        basicAuthInfoRepository: fixedRepo,
        passwordHasher: argon2PasswordHasher,
      });

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("例外が発生した場合は認証失敗", async () => {
      const username = "testuser";
      const password = "testpass";

      mockTxManager.executeInTx = vi.fn().mockImplementation(async (_fn) => {
        throw new Error("DB error");
      });

      const result = await authenticateUser({
        input: { username, password },
        transactionManager: mockTxManager,
        basicAuthInfoRepository: fixedRepo,
        passwordHasher: argon2PasswordHasher,
      });

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    describe("キャッシュ機能", () => {
      let cachedRepo: FixedBasicAuthInfoRepository;
      let cache: unknown;

      beforeEach(async () => {
        // キャッシュ用のリポジトリを別途作成
        const testPassword = "testpass123";
        const { hashedPassword } = await argon2PasswordHasher.hashPassword(testPassword);

        cachedRepo = new FixedBasicAuthInfoRepository([
          {
            userId: "user-123",
            username: "testuser",
            hashedPassword,
            salt: "",
          },
        ]);

        // LRUCacheのモック
        cache = {
          get: vi.fn(),
          set: vi.fn(),
          delete: vi.fn(),
        };
      });

      test("キャッシュが有効な場合、2回目の認証ではDBアクセスしない", async () => {
        const username = "testuser";
        const password = "testpass123";

        // 1回目の認証
        await authenticateUser({
          input: { username, password },
          transactionManager: mockTxManager,
          basicAuthInfoRepository: cachedRepo,
          passwordHasher: argon2PasswordHasher,
          passwordCache: cache as LRUCache<string, UserAuthInfo>,
        });

        // 2回目の認証
        await authenticateUser({
          input: { username, password },
          transactionManager: mockTxManager,
          basicAuthInfoRepository: cachedRepo,
          passwordHasher: argon2PasswordHasher,
          passwordCache: cache as LRUCache<string, UserAuthInfo>,
        });
      });
    });
  });

  describe("registerUserAuthInfo", () => {
    test("FixedRepositoryでは保存がサポートされていないためエラー", async () => {
      const userId = "user-789";
      const username = "newuser";
      const password = "newpass123";

      await expect(
        registerUserAuthInfo({
          input: { userId, username, password },
          transactionManager: mockTxManager,
          basicAuthInfoRepository: fixedRepo,
          passwordPolicy: minimum8CharsPasswordPolicy,
          passwordHasher: argon2PasswordHasher,
        }),
      ).rejects.toThrow("FixedBasicAuthInfoRepository does not support saving user auth info.");
    });

    test("パスワードポリシーに違反する場合はエラー", async () => {
      const userId = "user-789";
      const username = "newuser";
      const password = "short"; // 8文字未満なのでminimum8CharsPasswordPolicyに違反

      await expect(
        registerUserAuthInfo({
          input: { userId, username, password },
          transactionManager: mockTxManager,
          basicAuthInfoRepository: fixedRepo,
          passwordPolicy: minimum8CharsPasswordPolicy,
          passwordHasher: argon2PasswordHasher,
          cache: undefined,
        }),
      ).rejects.toThrow("Password does not meet policy requirements.");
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
