import { NoopTransactionManager } from "@pkshatechnology/ags-swe-shared";
import type { LRUCache } from "lru-cache";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { FixedBasicAuthInfoRepository } from "./infra/db-mock.js";
import { argon2PasswordHasher } from "./infra/password-hasher-argon2.js";
import { minimum8CharsPasswordPolicy } from "./infra/password-policy-min8chars.js";
import { BasicAuthService } from "./service.js";
import type { BasicAuthInfoRepository, UserAuthInfo } from "./types.js";

describe("BasicAuthService", () => {
  let mockTxManager: NoopTransactionManager;
  let fixedRepo: FixedBasicAuthInfoRepository;
  let service: BasicAuthService;

  beforeEach(async () => {
    mockTxManager = new NoopTransactionManager();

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
    service = new BasicAuthService({
      transactionManager: mockTxManager,
      repository: fixedRepo,
      hasher: argon2PasswordHasher,
      policy: minimum8CharsPasswordPolicy,
    });
  });

  describe("authenticate", () => {
    test("正常な認証が成功する", async () => {
      const username = "testuser";
      const password = "testpass123";

      const result = await service.authenticate(username, password);

      expect(result).toEqual({
        isAuthenticated: true,
        userId: "user-123",
        username: "testuser",
      });
    });

    test("存在しないユーザーの場合は認証失敗", async () => {
      const username = "nonexistent";
      const password = "testpass123";

      const result = await service.authenticate(username, password);

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("パスワードが間違っている場合は認証失敗", async () => {
      const username = "testuser";
      const password = "wrongpass";

      const result = await service.authenticate(username, password);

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

      const result = await service.authenticate(username, password);

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    describe("キャッシュ機能", () => {
      let cachedService: BasicAuthService;
      let cache: LRUCache<string, UserAuthInfo>;

      beforeEach(async () => {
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

        cache = {
          get: vi.fn(),
          set: vi.fn(),
          delete: vi.fn(),
        } as unknown as LRUCache<string, UserAuthInfo>;

        cachedService = new BasicAuthService({
          transactionManager: mockTxManager,
          repository: cachedRepo,
          hasher: argon2PasswordHasher,
          cache,
        });
      });

      test("キャッシュが有効な場合、2回目の認証ではDBアクセスしない", async () => {
        const username = "testuser";
        const password = "testpass123";

        // 1回目の認証
        await cachedService.authenticate(username, password);

        // 2回目の認証 - キャッシュから取得されることを確認
        vi.mocked(cache.get).mockReturnValue({
          userId: "user-123",
          username: "testuser",
          hashedPassword: await argon2PasswordHasher
            .hashPassword(password)
            .then((res) => res.hashedPassword),
          salt: "",
        });

        const result = await cachedService.authenticate(username, password);

        expect(result.isAuthenticated).toBe(true);
        expect(cache.get).toHaveBeenCalledWith(username);
      });
    });
  });

  describe("register", () => {
    test("パスワードポリシーに違反する場合はエラー", async () => {
      const userId = "user-789";
      const username = "newuser";
      const password = "short";

      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await expect(service.register(userId, username, password)).rejects.toThrow(
          "Password does not meet policy requirements:",
        );
      } finally {
        consoleSpy.mockRestore();
      }
    });

    test("正常な登録処理", async () => {
      const mockRepo: BasicAuthInfoRepository = {
        getUserAuthInfoByUsername: vi.fn(),
        saveUserAuthInfo: vi.fn().mockResolvedValue(undefined),
        deleteUserAuthInfoByUsername: vi.fn(),
      };

      const mockService = new BasicAuthService({
        transactionManager: mockTxManager,
        repository: mockRepo,
        hasher: argon2PasswordHasher,
        policy: minimum8CharsPasswordPolicy,
      });

      const userId = "user-789";
      const username = "newuser";
      const password = "newpass123";

      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await expect(mockService.register(userId, username, password)).resolves.not.toThrow();
      } finally {
        consoleSpy.mockRestore();
      }

      expect(mockRepo.saveUserAuthInfo).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId,
          username,
          hashedPassword: expect.any(String),
          salt: expect.any(String),
        }),
      );
    });
  });

  describe("deleteUserAuthInfo", () => {
    test("正常な削除処理", async () => {
      const mockRepo: BasicAuthInfoRepository = {
        getUserAuthInfoByUsername: vi.fn(),
        saveUserAuthInfo: vi.fn(),
        deleteUserAuthInfoByUsername: vi.fn().mockResolvedValue(undefined),
      };

      const mockService = new BasicAuthService({
        transactionManager: mockTxManager,
        repository: mockRepo,
        hasher: argon2PasswordHasher,
      });

      const username = "testuser";

      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await expect(mockService.deleteUserAuthInfo(username)).resolves.not.toThrow();
      } finally {
        consoleSpy.mockRestore();
      }

      expect(mockRepo.deleteUserAuthInfoByUsername).toHaveBeenCalledWith(
        expect.anything(),
        username,
      );
    });

    test("キャッシュからも削除される", async () => {
      const mockRepo: BasicAuthInfoRepository = {
        getUserAuthInfoByUsername: vi.fn(),
        saveUserAuthInfo: vi.fn(),
        deleteUserAuthInfoByUsername: vi.fn().mockResolvedValue(undefined),
      };

      const cache = {
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn(),
      } as unknown as LRUCache<string, UserAuthInfo>;

      const mockService = new BasicAuthService({
        transactionManager: mockTxManager,
        repository: mockRepo,
        hasher: argon2PasswordHasher,
        cache,
      });

      const username = "testuser";

      await mockService.deleteUserAuthInfo(username);

      expect(mockRepo.deleteUserAuthInfoByUsername).toHaveBeenCalledWith(
        expect.anything(),
        username,
      );
      expect(cache.delete).toHaveBeenCalledWith(username);
    });

    test("リポジトリエラー時はエラーが再スローされる", async () => {
      const mockRepo: BasicAuthInfoRepository = {
        getUserAuthInfoByUsername: vi.fn(),
        saveUserAuthInfo: vi.fn(),
        deleteUserAuthInfoByUsername: vi.fn().mockRejectedValue(new Error("Repository error")),
      };

      const mockService = new BasicAuthService({
        transactionManager: mockTxManager,
        repository: mockRepo,
        hasher: argon2PasswordHasher,
      });

      const username = "testuser";

      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await expect(mockService.deleteUserAuthInfo(username)).rejects.toThrow("Repository error");
      } finally {
        consoleSpy.mockRestore();
      }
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
      expect(result.salt).toBe("");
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
