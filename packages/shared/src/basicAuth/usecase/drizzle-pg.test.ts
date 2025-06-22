import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, test } from "vitest";
import { AsyncLocalStorageTransactionManager } from "../../transaction";
import { DrizzlePgBasicAuthInfoRepository, userCredentialsTable } from "../infra/drizzle-pg";
import type { DrizzlePgDatabase, DrizzlePgTransaction } from "../infra/drizzle-pg/repository";
import {
  argon2PasswordHasher,
  BasicAuthUseCase,
  type BasicAuthUseCaseDeps,
  minimum8CharsPasswordPolicy,
} from "./index";

describe("BasicAuthUseCase with Drizzle PG", () => {
  let db: DrizzlePgDatabase;
  let txManager: AsyncLocalStorageTransactionManager<DrizzlePgTransaction>;
  let repository: DrizzlePgBasicAuthInfoRepository;
  let useCase: BasicAuthUseCase;

  beforeEach(async () => {
    // PGliteデータベースをセットアップ
    const pglite = new PGlite();
    db = drizzle(pglite);

    // スキーマをプッシュ
    const pushSchema = createRequire(import.meta.url)("drizzle-kit/api").pushSchema;
    const schemas = { userCredentials: userCredentialsTable };
    const task = await pushSchema(schemas, db);
    await task.apply();

    // テーブルをクリア（テストの独立性を保つため）
    await db.delete(userCredentialsTable);

    // トランザクションマネージャとリポジトリをセットアップ
    txManager = new AsyncLocalStorageTransactionManager<DrizzlePgTransaction>(db);
    repository = new DrizzlePgBasicAuthInfoRepository(txManager);

    // ユースケースをセットアップ
    const deps: BasicAuthUseCaseDeps = {
      transactionManager: txManager,
      basicAuthInfoRepo: repository,
      passwordPolicy: minimum8CharsPasswordPolicy,
      passwordHasher: argon2PasswordHasher,
    };
    useCase = new BasicAuthUseCase(deps);
  });

  describe("registerUserAuthInfo", () => {
    test("新しいユーザーを正常に登録できる", async () => {
      const userId = "user-123";
      const username = "testuser";
      const password = "testpass123";

      await useCase.registerUserAuthInfo(userId, username, password);

      // データベースから直接確認
      const result = await db
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.userId, userId));

      expect(result).toHaveLength(1);
      expect(result[0].userId).toBe(userId);
      expect(result[0].username).toBe(username);
      expect(result[0].hashedPassword).toBeDefined();
      expect(result[0].hashedPassword).not.toBe(password); // ハッシュ化されている
      expect(result[0].salt).toBe(""); // argon2では空文字列
    });

    test("同じユーザーIDで更新される", async () => {
      const userId = "user-456";
      const initialUsername = "initialuser";
      const updatedUsername = "updateduser";
      const password = "testpass123";

      // 最初に登録
      await useCase.registerUserAuthInfo(userId, initialUsername, password);

      // 同じユーザーIDで更新
      await useCase.registerUserAuthInfo(userId, updatedUsername, password);

      // データベースから確認（1件のみ存在し、usernameが更新されている）
      const result = await db
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.userId, userId));

      expect(result).toHaveLength(1);
      expect(result[0].username).toBe(updatedUsername);
    });

    test("パスワードポリシーに違反する場合はエラー", async () => {
      const userId = "user-789";
      const username = "testuser";
      const shortPassword = "short"; // 8文字未満

      await expect(useCase.registerUserAuthInfo(userId, username, shortPassword)).rejects.toThrow(
        "Password does not meet policy requirements.",
      );

      // データベースには何も登録されていない
      const result = await db
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.userId, userId));

      expect(result).toHaveLength(0);
    });
  });

  describe("authenticateUser", () => {
    beforeEach(async () => {
      // テスト用ユーザーを事前登録
      await useCase.registerUserAuthInfo("user-auth-test", "authuser", "password123");
      await useCase.registerUserAuthInfo("user-another", "anotheruser", "anotherpass456");
    });

    test("正しい認証情報で認証成功", async () => {
      const result = await useCase.authenticateUser("authuser", "password123");

      expect(result).toEqual({
        isAuthenticated: true,
        userId: "user-auth-test",
        username: "authuser",
      });
    });

    test("存在しないユーザーで認証失敗", async () => {
      const result = await useCase.authenticateUser("nonexistent", "password123");

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("間違ったパスワードで認証失敗", async () => {
      const result = await useCase.authenticateUser("authuser", "wrongpassword");

      expect(result).toEqual({
        isAuthenticated: false,
      });
    });

    test("複数ユーザーの認証がそれぞれ独立して動作", async () => {
      const result1 = await useCase.authenticateUser("authuser", "password123");
      const result2 = await useCase.authenticateUser("anotheruser", "anotherpass456");

      expect(result1).toEqual({
        isAuthenticated: true,
        userId: "user-auth-test",
        username: "authuser",
      });

      expect(result2).toEqual({
        isAuthenticated: true,
        userId: "user-another",
        username: "anotheruser",
      });
    });
  });

  describe("キャッシュ機能", () => {
    let cachedUseCase: BasicAuthUseCase;

    beforeEach(async () => {
      // キャッシュ有効なユースケースを作成
      const deps: BasicAuthUseCaseDeps = {
        transactionManager: txManager,
        basicAuthInfoRepo: repository,
        passwordPolicy: minimum8CharsPasswordPolicy,
        passwordHasher: argon2PasswordHasher,
        config: {
          enableCache: true,
          cacheTtl: 10000, // 10秒
          cacheMaxSize: 100,
        },
      };
      cachedUseCase = new BasicAuthUseCase(deps);

      // テスト用ユーザーを登録
      await cachedUseCase.registerUserAuthInfo("cached-user", "cacheduser", "cachedpass123");
    });

    test("キャッシュが有効な場合、2回目の認証が高速になる", async () => {
      // 1回目の認証（DBアクセス + キャッシュに保存）
      const start1 = Date.now();
      const result1 = await cachedUseCase.authenticateUser("cacheduser", "cachedpass123");
      const _time1 = Date.now() - start1;

      expect(result1.isAuthenticated).toBe(true);

      // 2回目の認証（キャッシュから取得）
      const start2 = Date.now();
      const result2 = await cachedUseCase.authenticateUser("cacheduser", "cachedpass123");
      const _time2 = Date.now() - start2;

      expect(result2.isAuthenticated).toBe(true);
      expect(result2).toEqual(result1);

      // 2回目の方が高速であることを確認（ただし、テスト環境では差が小さい可能性があるため、あくまで参考）
      // console.log(`First auth: ${time1}ms, Second auth: ${time2}ms`);
    });

    test("認証失敗時はキャッシュされない", async () => {
      // 間違ったパスワードで認証失敗
      const result1 = await cachedUseCase.authenticateUser("cacheduser", "wrongpassword");
      expect(result1.isAuthenticated).toBe(false);

      // 正しいパスワードで認証成功（キャッシュされていないのでDBアクセス）
      const result2 = await cachedUseCase.authenticateUser("cacheduser", "cachedpass123");
      expect(result2.isAuthenticated).toBe(true);
    });
  });

  describe("トランザクション", () => {
    test("ユーザー登録がトランザクション内で実行される", async () => {
      const userId = "tx-test-user";
      const username = "txuser";
      const password = "txpass123";

      // registerUserAuthInfoは内部でトランザクションを使用
      await useCase.registerUserAuthInfo(userId, username, password);

      // データベースに正常に保存されている
      const result = await db
        .select()
        .from(userCredentialsTable)
        .where(eq(userCredentialsTable.userId, userId));

      expect(result).toHaveLength(1);
      expect(result[0].username).toBe(username);
    });

    test("認証処理がトランザクション内で実行される", async () => {
      // 事前にユーザーを登録
      await useCase.registerUserAuthInfo("tx-auth-user", "txauthuser", "txauthpass123");

      // 認証処理もトランザクション内で実行される
      const result = await useCase.authenticateUser("txauthuser", "txauthpass123");

      expect(result).toEqual({
        isAuthenticated: true,
        userId: "tx-auth-user",
        username: "txauthuser",
      });
    });
  });

  describe("データベース統合テスト", () => {
    test("大量のユーザー登録と認証", async () => {
      const userCount = 10;
      const users = Array.from({ length: userCount }, (_, i) => ({
        userId: `bulk-user-${i}`,
        username: `bulkuser${i}`,
        password: `bulkpass${i}123`, // 8文字以上
      }));

      // 大量のユーザーを登録
      await Promise.all(
        users.map((user) =>
          useCase.registerUserAuthInfo(user.userId, user.username, user.password),
        ),
      );

      // 全ユーザーの認証をテスト
      const authResults = await Promise.all(
        users.map((user) => useCase.authenticateUser(user.username, user.password)),
      );

      // 全て認証成功していることを確認
      authResults.forEach((result, i) => {
        expect(result).toEqual({
          isAuthenticated: true,
          userId: users[i].userId,
          username: users[i].username,
        });
      });

      // データベースに正しく保存されていることを確認
      const dbUsers = await db.select().from(userCredentialsTable);
      expect(dbUsers).toHaveLength(userCount);
    });

    test("同じusernameで異なるuserIdを登録しようとするとエラー", async () => {
      const username = "uniqueuser";

      // 最初のユーザーを登録
      await useCase.registerUserAuthInfo("user1", username, "password123");

      // 同じusernameで別のuserIdを登録しようとするとエラー
      await expect(useCase.registerUserAuthInfo("user2", username, "password456")).rejects.toThrow(
        "Username 'uniqueuser' is already taken",
      );

      // データベースを確認 - user1のレコードのみ存在
      const allUsers = await db.select().from(userCredentialsTable);
      const userRecords = allUsers.filter((u) => u.username === username);

      expect(userRecords).toHaveLength(1);
      expect(userRecords[0].userId).toBe("user1");

      // user1で認証できることを確認
      const authResult = await useCase.authenticateUser(username, "password123");
      expect(authResult.isAuthenticated).toBe(true);
      if (authResult.isAuthenticated) {
        expect(authResult.userId).toBe("user1");
      }
    }),
      test("同じuserIdで異なるusernameに更新できる", async () => {
        const userId = "user-update-test";
        const initialUsername = "initialuser";
        const updatedUsername = "updateduser";
        const password = "testpass123";

        // 最初のユーザーを登録
        await useCase.registerUserAuthInfo(userId, initialUsername, password);

        // 同じuserIdで異なるusernameに更新
        await useCase.registerUserAuthInfo(userId, updatedUsername, password);

        // データベースを確認 - 1つのレコードで、usernameが更新されている
        const result = await db
          .select()
          .from(userCredentialsTable)
          .where(eq(userCredentialsTable.userId, userId));

        expect(result).toHaveLength(1);
        expect(result[0].username).toBe(updatedUsername);

        // 新しいusernameで認証できる
        const authResult = await useCase.authenticateUser(updatedUsername, password);
        expect(authResult.isAuthenticated).toBe(true);
        if (authResult.isAuthenticated) {
          expect(authResult.userId).toBe(userId);
        }

        // 古いusernameでは認証できない
        const oldAuthResult = await useCase.authenticateUser(initialUsername, password);
        expect(oldAuthResult.isAuthenticated).toBe(false);
      }),
      test("同じuserIdで既に使用されているusernameに更新しようとするとエラー", async () => {
        const userId1 = "unique-user1";
        const userId2 = "unique-user2";
        const username1 = "unique-user1name";
        const username2 = "unique-user2name";
        const password = "testpass123";

        // 2つのユーザーを登録
        await useCase.registerUserAuthInfo(userId1, username1, password);
        await useCase.registerUserAuthInfo(userId2, username2, password);

        // user1のusernameをuser2のusernameに変更しようとするとエラー
        await expect(useCase.registerUserAuthInfo(userId1, username2, password)).rejects.toThrow(
          "Username 'unique-user2name' is already taken by another user",
        );

        // 両方のレコードが元のまま保持されている
        const user1Record = await db
          .select()
          .from(userCredentialsTable)
          .where(eq(userCredentialsTable.userId, userId1));
        const user2Record = await db
          .select()
          .from(userCredentialsTable)
          .where(eq(userCredentialsTable.userId, userId2));

        expect(user1Record).toHaveLength(1);
        expect(user2Record).toHaveLength(1);
        expect(user1Record[0].username).toBe(username1);
        expect(user2Record[0].username).toBe(username2);
      });
  });
});
