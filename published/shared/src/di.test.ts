import { beforeEach, describe, expect, test, vi } from "vitest";
import { CircularDependencyError, DIContainer, NoProviderError } from "./di.js";

describe("DIContainer", () => {
  let container: DIContainer;

  beforeEach(() => {
    container = new DIContainer();
  });

  describe("基本機能", () => {
    describe("依存関係の登録", () => {
      test("registerConst で値が登録できる", async () => {
        const value = "test value";
        const token = container.registerConst("TEST_VALUE", value);

        const resolved = await container.resolve(token);
        expect(resolved).toBe(value);
      });

      test("register でプロバイダーが登録できる", async () => {
        const token = container.register({
          key: "TEST_PROVIDER",
          factory: () => "provider value",
        });

        const resolved = await container.resolve(token);
        expect(resolved).toBe("provider value");
      });

      test("同じキーで複数の値を登録できる（新APIでは異なるトークンが生成される）", () => {
        const token1 = container.registerConst("DUPLICATE_TOKEN", "first");
        const token2 = container.registerConst("DUPLICATE_TOKEN", "second");

        // 異なるトークンが生成されることを確認
        expect(token1).not.toBe(token2);
        expect(token1.description).toBe("DUPLICATE_TOKEN");
        expect(token2.description).toBe("DUPLICATE_TOKEN");
      });
    });

    describe("依存解決", () => {
      test("resolve で登録した値が取得できる", async () => {
        const token = container.registerConst("NUMBER_TOKEN", 42);

        const resolved = await container.resolve(token);
        expect(resolved).toBe(42);
      });

      test("resolve でプロバイダーから生成されたインスタンスが取得できる", async () => {
        class TestService {
          constructor(public readonly id: string) {}
        }

        const token = container.register({
          key: "SERVICE_TOKEN",
          factory: () => new TestService("test-id"),
        });

        const resolved = await container.resolve(token);

        expect(resolved).toBeInstanceOf(TestService);
        expect(resolved.id).toBe("test-id");
      });

      test("同じトークンを複数回解決すると同じインスタンスが返る（シングルトン）", async () => {
        class TestService {
          constructor(public readonly id: string = Math.random().toString()) {}
        }

        const token = container.register({
          key: "SINGLETON_TOKEN",
          factory: () => new TestService(),
        });

        const instance1 = await container.resolve(token);
        const instance2 = await container.resolve(token);

        expect(instance1).toBe(instance2);
        expect(instance1.id).toBe(instance2.id);
      });
    });

    describe("依存関係の連鎖", () => {
      test("依存関係を持つプロバイダーが正しく解決される", async () => {
        const dbToken = container.register({
          key: "DB",
          factory: () => ({
            query: (sql: string) => `result: ${sql}`,
          }),
        });

        const serviceToken = container.register({
          key: "SERVICE",
          dependencies: { db: dbToken },
          factory: ({ db }) => ({
            getData: () => db.query("SELECT * FROM users"),
          }),
        });

        const service = await container.resolve(serviceToken);
        expect(service.getData()).toBe("result: SELECT * FROM users");
      });

      test("複数レベルの依存関係が正しく解決される", async () => {
        const configToken = container.register({
          key: "CONFIG",
          factory: () => ({ dbUrl: "postgresql://localhost:5432/test" }),
        });

        const dbToken = container.register({
          key: "DB",
          dependencies: { config: configToken },
          factory: ({ config }) => ({
            connect: () => `connected to ${config.dbUrl}`,
          }),
        });

        const serviceToken = container.register({
          key: "SERVICE",
          dependencies: { db: dbToken },
          factory: ({ db }) => ({
            process: () => `processing with ${db.connect()}`,
          }),
        });

        const service = await container.resolve(serviceToken);
        expect(service.process()).toBe(
          "processing with connected to postgresql://localhost:5432/test",
        );
      });

      test("依存関係の引数が正しく渡される", async () => {
        const token1 = container.registerConst("TOKEN1", "hello");
        const token2 = container.registerConst("TOKEN2", 42);

        const serviceToken = container.register({
          key: "SERVICE",
          dependencies: { str: token1, num: token2 },
          factory: ({ str, num }) => ({
            result: `${str} ${num}`,
          }),
        });

        const service = await container.resolve(serviceToken);
        expect(service.result).toBe("hello 42");
      });
    });

    describe("非同期処理", () => {
      test("非同期ファクトリ関数が正しく動作する", async () => {
        const token = container.register({
          key: "ASYNC_TOKEN",
          factory: async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return "async result";
          },
        });

        const resolved = await container.resolve(token);
        expect(resolved).toBe("async result");
      });

      test("非同期依存関係が正しく解決される", async () => {
        const asyncDepToken = container.register({
          key: "ASYNC_DEP",
          factory: async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return "async dependency";
          },
        });

        const serviceToken = container.register({
          key: "SERVICE",
          dependencies: { dep: asyncDepToken },
          factory: async ({ dep }) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            return `service with ${dep}`;
          },
        });

        const service = await container.resolve(serviceToken);
        expect(service).toBe("service with async dependency");
      });
    });

    describe("エラーハンドリング", () => {
      test("未登録のトークンを解決しようとするとNoProviderErrorが発生", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        // biome-ignore lint/suspicious/noExplicitAny: Test requires invalid token type
        const token = Symbol("UNREGISTERED_TOKEN") as any;

        await expect(container.resolve(token)).rejects.toThrow(NoProviderError);
        await expect(container.resolve(token)).rejects.toThrow(
          "No provider for UNREGISTERED_TOKEN",
        );

        consoleSpy.mockRestore();
      });

      test("循環依存があるとCircularDependencyErrorが発生", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const tokenA = container.register({
          key: "TOKEN_A",
          // biome-ignore lint/suspicious/noExplicitAny: Test requires dynamic dependencies setup
          dependencies: {} as any, // 後で設定
          // biome-ignore lint/suspicious/noExplicitAny: Test factory with dynamic parameters
          factory: ({ b }: any) => ({ name: `A depends on ${b.name}` }),
        });

        const tokenB = container.register({
          key: "TOKEN_B",
          dependencies: { a: tokenA },
          factory: ({ a }) => ({ name: `B depends on ${a.name}` }),
        });

        // tokenA の dependencies を後から設定して循環依存を作る
        // これは新しいAPIでは直接的にはできないので、overrideProvider を使用
        container.override(tokenA, {
          dependencies: { b: tokenB },
          factory: ({ b }) => ({ name: `A depends on ${b.name}` }),
        });

        await expect(container.resolve(tokenA)).rejects.toThrow(CircularDependencyError);
        await expect(container.resolve(tokenA)).rejects.toThrow("Circular dependency detected");

        consoleSpy.mockRestore();
      });

      test("ファクトリ関数でエラーが発生した場合の処理", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const token = container.register({
          key: "ERROR_TOKEN",
          factory: () => {
            throw new Error("Factory error");
          },
        });

        await expect(container.resolve(token)).rejects.toThrow("Factory error");

        // エラー後に再解決すると再度ファクトリが呼ばれる
        await expect(container.resolve(token)).rejects.toThrow("Factory error");

        consoleSpy.mockRestore();
      });
    });

    describe("オーバーライド機能", () => {
      test("overrideConst でテスト用の値に差し替えできる", async () => {
        const token = container.registerConst("OVERRIDE_TOKEN", "original value");

        container.overrideConst(token, "test value");

        const resolved = await container.resolve(token);
        expect(resolved).toBe("test value");
      });

      test("overrideProvider でテスト用のプロバイダーに差し替えできる", async () => {
        const token = container.register({
          key: "OVERRIDE_PROVIDER_TOKEN",
          factory: () => ({ getValue: (): string => "original" }),
        });

        container.override(token, {
          factory: () => ({ getValue: () => "test" }),
        });

        const resolved = await container.resolve(token);
        expect(resolved.getValue()).toBe("test");
      });

      test("clearOverrides でオーバーライドがクリアされる", async () => {
        const token = container.registerConst("CLEAR_OVERRIDE_TOKEN", "original value");

        container.overrideConst(token, "override value");

        let resolved = await container.resolve(token);
        expect(resolved).toBe("override value");

        container.clearOverrides();
        resolved = await container.resolve(token);
        expect(resolved).toBe("original value");
      });
    });
  });

  describe("レースコンディション対策", () => {
    describe("並行解決でのレースコンディション防止", () => {
      test("同じトークンを複数のタスクで同時にresolveしてもシングルトンが保たれる", async () => {
        let factoryCallCount = 0;

        class TestService {
          constructor(public readonly id: string) {
            factoryCallCount++;
          }
        }

        const token = container.register({
          key: "CONCURRENT_TOKEN",
          factory: async () => {
            // 非同期処理をシミュレート
            await new Promise((resolve) => setTimeout(resolve, 10));
            return new TestService(Math.random().toString());
          },
        });

        // 同時に複数回解決
        const promises = Array.from({ length: 5 }, () => container.resolve(token));
        const instances = await Promise.all(promises);

        // 全て同じインスタンスであることを確認
        const firstInstance = instances[0];
        for (const instance of instances) {
          expect(instance).toBe(firstInstance);
          expect(instance.id).toBe(firstInstance.id);
        }

        // ファクトリが1回だけ呼ばれることを確認
        expect(factoryCallCount).toBe(1);
      });

      test("依存関係を持つトークンを並行解決してもインスタンスが重複しない", async () => {
        let dbFactoryCallCount = 0;
        let serviceFactoryCallCount = 0;

        const dbToken = container.register({
          key: "CONCURRENT_DB",
          factory: async () => {
            dbFactoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            return { id: Math.random().toString() };
          },
        });

        const serviceToken = container.register({
          key: "CONCURRENT_SERVICE",
          dependencies: { db: dbToken },
          factory: async ({ db }) => {
            serviceFactoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            return { dbId: db.id };
          },
        });

        // 同時に複数回解決
        const promises = Array.from({ length: 3 }, () => container.resolve(serviceToken));
        const services = await Promise.all(promises);

        // 全て同じインスタンスであることを確認
        const firstService = services[0];
        for (const service of services) {
          expect(service).toBe(firstService);
          expect(service.dbId).toBe(firstService.dbId);
        }

        // 各ファクトリが1回だけ呼ばれることを確認
        expect(dbFactoryCallCount).toBe(1);
        expect(serviceFactoryCallCount).toBe(1);
      });

      test("ファクトリ関数が複数回呼ばれないことを確認", async () => {
        const factoryMock = vi.fn().mockResolvedValue("test value");

        const token = container.register({
          key: "FACTORY_CALL_COUNT_TOKEN",
          factory: factoryMock,
        });

        // 同時に複数回解決
        const promises = Array.from({ length: 10 }, () => container.resolve(token));
        const results = await Promise.all(promises);

        // 全て同じ値であることを確認
        for (const result of results) {
          expect(result).toBe("test value");
        }

        // ファクトリが1回だけ呼ばれることを確認
        expect(factoryMock).toHaveBeenCalledTimes(1);
      });

      test("非同期ファクトリでの並行解決が正しく動作する", async () => {
        let constructorCallCount = 0;

        class AsyncService {
          constructor(public readonly timestamp: number) {
            constructorCallCount++;
          }

          static async create(): Promise<AsyncService> {
            await new Promise((resolve) => setTimeout(resolve, 20));
            return new AsyncService(Date.now());
          }
        }

        const token = container.register({
          key: "ASYNC_CONCURRENT_TOKEN",
          factory: () => AsyncService.create(),
        });

        // 同時に複数回解決
        const promises = Array.from({ length: 5 }, () => container.resolve(token));
        const instances = await Promise.all(promises);

        // 全て同じインスタンスであることを確認
        const firstInstance = instances[0];
        for (const instance of instances) {
          expect(instance).toBe(firstInstance);
          expect(instance.timestamp).toBe(firstInstance.timestamp);
        }

        // コンストラクタが1回だけ呼ばれることを確認
        expect(constructorCallCount).toBe(1);
      });
    });

    describe("エラー時のレースコンディション", () => {
      test("ファクトリ関数でエラーが発生した場合、他の並行タスクも同じエラーを受け取る", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const errorMessage = "Factory error in concurrent test";
        let factoryCallCount = 0;

        const token = container.register({
          key: "CONCURRENT_ERROR_TOKEN",
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            throw new Error(errorMessage);
          },
        });

        // 同時に複数回解決
        const promises = Array.from({ length: 5 }, () => container.resolve(token));

        // 全てのPromiseが同じエラーで失敗することを確認
        const results = await Promise.allSettled(promises);

        for (const result of results) {
          expect(result.status).toBe("rejected");
          if (result.status === "rejected") {
            expect(result.reason).toBeInstanceOf(Error);
            expect(result.reason.message).toBe(errorMessage);
          }
        }

        // ファクトリが1回だけ呼ばれることを確認
        expect(factoryCallCount).toBe(1);

        consoleSpy.mockRestore();
      });

      test("エラー後の再解決で新しいインスタンス生成が試行される", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        let factoryCallCount = 0;

        const token = container.register({
          key: "RETRY_AFTER_ERROR_TOKEN",
          factory: async () => {
            factoryCallCount++;
            if (factoryCallCount === 1) {
              throw new Error("First attempt failed");
            }
            return "success on retry";
          },
        });

        // 最初の解決は失敗
        await expect(container.resolve(token)).rejects.toThrow("First attempt failed");
        expect(factoryCallCount).toBe(1);

        // 再解決は成功
        const result = await container.resolve(token);
        expect(result).toBe("success on retry");
        expect(factoryCallCount).toBe(2);

        consoleSpy.mockRestore();
      });

      test("エラー発生時にキャッシュが正しくクリアされる", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        let factoryCallCount = 0;

        const token = container.register({
          key: "CACHE_CLEAR_TOKEN",
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            throw new Error("Always fails");
          },
        });

        // 複数回エラーが発生することを確認（キャッシュされていない）
        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(1);

        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(2);

        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(3);

        consoleSpy.mockRestore();
      });

      test("エラー発生中の並行解決が正しく処理される", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        let factoryCallCount = 0;
        const errorMessage = "Concurrent error test";

        const token = container.register({
          key: "CONCURRENT_ERROR_HANDLING_TOKEN",
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 15));
            throw new Error(errorMessage);
          },
        });

        // 最初のグループ：同時にエラーが発生
        const firstGroup = Array.from({ length: 3 }, () => container.resolve(token));
        const firstResults = await Promise.allSettled(firstGroup);

        for (const result of firstResults) {
          expect(result.status).toBe("rejected");
          if (result.status === "rejected") {
            expect(result.reason.message).toBe(errorMessage);
          }
        }

        // ファクトリが1回だけ呼ばれることを確認
        expect(factoryCallCount).toBe(1);

        // 少し待ってから次のグループ：再度エラーが発生
        await new Promise((resolve) => setTimeout(resolve, 20));

        const secondGroup = Array.from({ length: 2 }, () => container.resolve(token));
        const secondResults = await Promise.allSettled(secondGroup);

        for (const result of secondResults) {
          expect(result.status).toBe("rejected");
          if (result.status === "rejected") {
            expect(result.reason.message).toBe(errorMessage);
          }
        }

        // ファクトリが再度1回呼ばれることを確認
        expect(factoryCallCount).toBe(2);

        consoleSpy.mockRestore();
      });
    });
  });

  describe("開発時チェック機能", () => {
    describe("validateAllDependencies", () => {
      test("全ての依存関係が正常に解決できる場合はエラーが発生しない", async () => {
        const token1 = container.registerConst("VALID_TOKEN_1", "test");
        const token2 = container.registerConst("VALID_TOKEN_2", 42);
        const _token3 = container.register({
          key: "VALID_TOKEN_3",
          dependencies: { str: token1, num: token2 },
          factory: ({ str, num }) => ({ value: `${str}-${num}` }),
        });

        await expect(container.validateAllDependencies()).resolves.not.toThrow();
      });

      test("一部の依存関係が解決できない場合はエラーメッセージをまとめて表示", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const _validToken = container.registerConst("VALID_TOKEN", "valid");
        // biome-ignore lint/suspicious/noExplicitAny: Test requires invalid token type
        const missingToken = Symbol("MISSING_DEP") as any;

        const _invalidToken1 = container.register({
          key: "INVALID_TOKEN_1",
          dependencies: { missing: missingToken },
          factory: ({ missing }) => missing,
        });

        const _invalidToken2 = container.register({
          key: "INVALID_TOKEN_2",
          factory: () => {
            throw new Error("Factory error");
          },
        });

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error;
          }
          expect(error.message).toContain("Dependency validation failed");
          expect(error.message).toContain("INVALID_TOKEN_1");
          expect(error.message).toContain("INVALID_TOKEN_2");
          expect(error.message).toContain("No provider for MISSING_DEP");
          expect(error.message).toContain("Factory error");
        }

        consoleSpy.mockRestore();
      });

      test("循環依存がある場合もエラーメッセージに含まれる", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const tokenA = container.register({
          key: "CIRCULAR_A",
          // biome-ignore lint/suspicious/noExplicitAny: Test requires dynamic dependencies setup
          dependencies: {} as any,
          // biome-ignore lint/suspicious/noExplicitAny: Test factory with dynamic parameters
          factory: ({ b }: any) => ({ name: `A-${b.name}` }),
        });

        const tokenB = container.register({
          key: "CIRCULAR_B",
          dependencies: { a: tokenA },
          factory: ({ a }) => ({ name: `B-${a.name}` }),
        });

        // 循環依存を作成
        container.override(tokenA, {
          dependencies: { b: tokenB },
          factory: ({ b }) => ({ name: `A-${b.name}` }),
        });

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error;
          }
          expect(error.message).toContain("Dependency validation failed");
          expect(error.message).toContain("CIRCULAR_A");
          expect(error.message).toContain("Circular dependency detected");
        }

        consoleSpy.mockRestore();
      });

      test("オーバーライドされた依存関係も検証対象に含まれる", async () => {
        const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const token = container.registerConst("OVERRIDE_VALIDATION_TOKEN", "original");

        // エラーを起こすオーバーライド
        container.override(token, {
          factory: () => {
            throw new Error("Override error");
          },
        });

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error;
          }
          expect(error.message).toContain("OVERRIDE_VALIDATION_TOKEN");
          expect(error.message).toContain("Override error");
        }

        consoleSpy.mockRestore();
      });

      test("登録されていない依存関係は検証対象外", async () => {
        const _registeredToken = container.registerConst("REGISTERED_TOKEN", "test");

        // 未登録のトークンは検証されない
        await expect(container.validateAllDependencies()).resolves.not.toThrow();
      });
    });
  });
});
