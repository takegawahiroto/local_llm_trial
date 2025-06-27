import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  CircularDependencyError,
  DIContainer,
  defineDependency,
  defineProvider,
  NoProviderError,
} from "./di.js";

describe("DIContainer", () => {
  let container: DIContainer;

  beforeEach(() => {
    container = new DIContainer();
  });

  describe("基本機能", () => {
    describe("依存関係の定義と登録", () => {
      test("defineDependency でトークンが正しく作成される", () => {
        const token1 = defineDependency<string>("TEST_TOKEN");
        const token2 = defineDependency<string>("TEST_TOKEN");

        // 同じ説明でも異なるトークンが生成される
        expect(token1).not.toBe(token2);
        expect(token1.description).toBe("TEST_TOKEN");
        expect(token2.description).toBe("TEST_TOKEN");
      });

      test("registerValue で値が登録できる", async () => {
        const token = defineDependency<string>("TEST_VALUE");
        const value = "test value";

        container.registerValue(token, value);
        const resolved = await container.resolve(token);

        expect(resolved).toBe(value);
      });

      test("registerProvider でプロバイダーが登録できる", async () => {
        const token = defineDependency<string>("TEST_PROVIDER");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => "provider value",
        });

        container.registerProvider(provider);
        const resolved = await container.resolve(token);

        expect(resolved).toBe("provider value");
      });

      test("同じトークンを重複登録するとエラーになる", () => {
        const token = defineDependency<string>("DUPLICATE_TOKEN");

        container.registerValue(token, "first");

        expect(() => {
          container.registerValue(token, "second");
        }).toThrow("Token already registered: DUPLICATE_TOKEN");
      });
    });

    describe("依存解決", () => {
      test("resolve で登録した値が取得できる", async () => {
        const token = defineDependency<number>("NUMBER_TOKEN");
        container.registerValue(token, 42);

        const resolved = await container.resolve(token);
        expect(resolved).toBe(42);
      });

      test("resolve でプロバイダーから生成されたインスタンスが取得できる", async () => {
        class TestService {
          constructor(public readonly id: string) {}
        }

        const token = defineDependency<TestService>("SERVICE_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => new TestService("test-id"),
        });

        container.registerProvider(provider);
        const resolved = await container.resolve(token);

        expect(resolved).toBeInstanceOf(TestService);
        expect(resolved.id).toBe("test-id");
      });

      test("同じトークンを複数回解決すると同じインスタンスが返る（シングルトン）", async () => {
        class TestService {
          constructor(public readonly id: string = Math.random().toString()) {}
        }

        const token = defineDependency<TestService>("SINGLETON_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => new TestService(),
        });

        container.registerProvider(provider);

        const instance1 = await container.resolve(token);
        const instance2 = await container.resolve(token);

        expect(instance1).toBe(instance2);
        expect(instance1.id).toBe(instance2.id);
      });
    });

    describe("依存関係の連鎖", () => {
      test("依存関係を持つプロバイダーが正しく解決される", async () => {
        const dbToken = defineDependency<{ query: (sql: string) => string }>("DB");
        const serviceToken = defineDependency<{ getData: () => string }>("SERVICE");

        const dbProvider = defineProvider(dbToken, {
          dependencies: {},
          factory: () => ({
            query: (sql: string) => `result: ${sql}`,
          }),
        });

        const serviceProvider = defineProvider(serviceToken, {
          dependencies: { db: dbToken },
          factory: ({ db }) => ({
            getData: () => db.query("SELECT * FROM users"),
          }),
        });

        container.registerProvider(dbProvider);
        container.registerProvider(serviceProvider);

        const service = await container.resolve(serviceToken);
        expect(service.getData()).toBe("result: SELECT * FROM users");
      });

      test("複数レベルの依存関係が正しく解決される", async () => {
        const configToken = defineDependency<{ dbUrl: string }>("CONFIG");
        const dbToken = defineDependency<{ connect: () => string }>("DB");
        const serviceToken = defineDependency<{ process: () => string }>("SERVICE");

        const configProvider = defineProvider(configToken, {
          dependencies: {},
          factory: () => ({ dbUrl: "postgresql://localhost:5432/test" }),
        });

        const dbProvider = defineProvider(dbToken, {
          dependencies: { config: configToken },
          factory: ({ config }) => ({
            connect: () => `connected to ${config.dbUrl}`,
          }),
        });

        const serviceProvider = defineProvider(serviceToken, {
          dependencies: { db: dbToken },
          factory: ({ db }) => ({
            process: () => `processing with ${db.connect()}`,
          }),
        });

        container.registerProvider(configProvider);
        container.registerProvider(dbProvider);
        container.registerProvider(serviceProvider);

        const service = await container.resolve(serviceToken);
        expect(service.process()).toBe(
          "processing with connected to postgresql://localhost:5432/test",
        );
      });

      test("依存関係の引数が正しく渡される", async () => {
        const token1 = defineDependency<string>("TOKEN1");
        const token2 = defineDependency<number>("TOKEN2");
        const serviceToken = defineDependency<{ result: string }>("SERVICE");

        container.registerValue(token1, "hello");
        container.registerValue(token2, 42);

        const serviceProvider = defineProvider(serviceToken, {
          dependencies: { str: token1, num: token2 },
          factory: ({ str, num }) => ({
            result: `${str} ${num}`,
          }),
        });

        container.registerProvider(serviceProvider);

        const service = await container.resolve(serviceToken);
        expect(service.result).toBe("hello 42");
      });
    });

    describe("非同期処理", () => {
      test("非同期ファクトリ関数が正しく動作する", async () => {
        const token = defineDependency<string>("ASYNC_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return "async result";
          },
        });

        container.registerProvider(provider);
        const resolved = await container.resolve(token);

        expect(resolved).toBe("async result");
      });

      test("非同期依存関係が正しく解決される", async () => {
        const asyncDepToken = defineDependency<string>("ASYNC_DEP");
        const serviceToken = defineDependency<string>("SERVICE");

        const asyncDepProvider = defineProvider(asyncDepToken, {
          dependencies: {},
          factory: async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return "async dependency";
          },
        });

        const serviceProvider = defineProvider(serviceToken, {
          dependencies: { dep: asyncDepToken },
          factory: async ({ dep }) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            return `service with ${dep}`;
          },
        });

        container.registerProvider(asyncDepProvider);
        container.registerProvider(serviceProvider);

        const service = await container.resolve(serviceToken);
        expect(service).toBe("service with async dependency");
      });
    });

    describe("エラーハンドリング", () => {
      test("未登録のトークンを解決しようとするとNoProviderErrorが発生", async () => {
        const token = defineDependency<string>("UNREGISTERED_TOKEN");

        await expect(container.resolve(token)).rejects.toThrow(NoProviderError);
        await expect(container.resolve(token)).rejects.toThrow(
          "No provider for UNREGISTERED_TOKEN",
        );
      });

      test("循環依存があるとCircularDependencyErrorが発生", async () => {
        const tokenA = defineDependency<{ name: string }>("TOKEN_A");
        const tokenB = defineDependency<{ name: string }>("TOKEN_B");

        const providerA = defineProvider(tokenA, {
          dependencies: { b: tokenB },
          factory: ({ b }) => ({ name: `A depends on ${b.name}` }),
        });

        const providerB = defineProvider(tokenB, {
          dependencies: { a: tokenA },
          factory: ({ a }) => ({ name: `B depends on ${a.name}` }),
        });

        container.registerProvider(providerA);
        container.registerProvider(providerB);

        await expect(container.resolve(tokenA)).rejects.toThrow(CircularDependencyError);
        await expect(container.resolve(tokenA)).rejects.toThrow(
          "Circular dependency detected:TOKEN_A -> TOKEN_B -> TOKEN_A",
        );
      });

      test("ファクトリ関数でエラーが発生した場合の処理", async () => {
        const token = defineDependency<string>("ERROR_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => {
            throw new Error("Factory error");
          },
        });

        container.registerProvider(provider);

        await expect(container.resolve(token)).rejects.toThrow("Factory error");

        // エラー後に再解決すると再度ファクトリが呼ばれる
        await expect(container.resolve(token)).rejects.toThrow("Factory error");
      });
    });

    describe("オーバーライド機能", () => {
      test("overrideValue でテスト用の値に差し替えできる", async () => {
        const token = defineDependency<string>("OVERRIDE_TOKEN");

        container.registerValue(token, "original value");
        container.overrideValue(token, "test value");

        const resolved = await container.resolve(token);
        expect(resolved).toBe("test value");
      });

      test("overrideProvider でテスト用のプロバイダーに差し替えできる", async () => {
        const token = defineDependency<{ getValue: () => string }>("OVERRIDE_PROVIDER_TOKEN");

        const originalProvider = defineProvider(token, {
          dependencies: {},
          factory: () => ({ getValue: () => "original" }),
        });

        const testProvider = defineProvider(token, {
          dependencies: {},
          factory: () => ({ getValue: () => "test" }),
        });

        container.registerProvider(originalProvider);
        container.overrideProvider(testProvider);

        const resolved = await container.resolve(token);
        expect(resolved.getValue()).toBe("test");
      });

      test("clearOverrides でオーバーライドがクリアされる", async () => {
        const token = defineDependency<string>("CLEAR_OVERRIDE_TOKEN");

        container.registerValue(token, "original value");
        container.overrideValue(token, "override value");

        let resolved = await container.resolve(token);
        expect(resolved).toBe("override value");

        container.clearOverrides();
        resolved = await container.resolve(token);
        expect(resolved).toBe("original value");
      });
    });

    describe("リソース管理", () => {
      test("disposeAll でDisposableなインスタンスが正しく破棄される", async () => {
        const disposeMock = vi.fn();

        class DisposableService {
          async dispose() {
            disposeMock();
          }
        }

        const token = defineDependency<DisposableService>("DISPOSABLE_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => new DisposableService(),
        });

        container.registerProvider(provider);

        // インスタンスを生成
        await container.resolve(token);

        // disposeAll を呼び出し
        await container.disposeAll();

        expect(disposeMock).toHaveBeenCalledTimes(1);
      });

      test("disposeAll で非Disposableなインスタンスはスキップされる", async () => {
        class NonDisposableService {
          getValue() {
            return "test";
          }
        }

        const token = defineDependency<NonDisposableService>("NON_DISPOSABLE_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => new NonDisposableService(),
        });

        container.registerProvider(provider);

        // インスタンスを生成
        const instance = await container.resolve(token);

        // disposeAll を呼び出し（エラーが発生しないことを確認）
        await expect(container.disposeAll()).resolves.not.toThrow();

        // インスタンスは正常に動作する
        expect(instance.getValue()).toBe("test");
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

        const token = defineDependency<TestService>("CONCURRENT_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            // 非同期処理をシミュレート
            await new Promise((resolve) => setTimeout(resolve, 10));
            return new TestService(Math.random().toString());
          },
        });

        container.registerProvider(provider);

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

        const dbToken = defineDependency<{ id: string }>("CONCURRENT_DB");
        const serviceToken = defineDependency<{ dbId: string }>("CONCURRENT_SERVICE");

        const dbProvider = defineProvider(dbToken, {
          dependencies: {},
          factory: async () => {
            dbFactoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            return { id: Math.random().toString() };
          },
        });

        const serviceProvider = defineProvider(serviceToken, {
          dependencies: { db: dbToken },
          factory: async ({ db }) => {
            serviceFactoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            return { dbId: db.id };
          },
        });

        container.registerProvider(dbProvider);
        container.registerProvider(serviceProvider);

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

        const token = defineDependency<string>("FACTORY_CALL_COUNT_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: factoryMock,
        });

        container.registerProvider(provider);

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

        const token = defineDependency<AsyncService>("ASYNC_CONCURRENT_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: () => AsyncService.create(),
        });

        container.registerProvider(provider);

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
        const errorMessage = "Factory error in concurrent test";
        let factoryCallCount = 0;

        const token = defineDependency<string>("CONCURRENT_ERROR_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            throw new Error(errorMessage);
          },
        });

        container.registerProvider(provider);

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
      });

      test("エラー後の再解決で新しいインスタンス生成が試行される", async () => {
        let factoryCallCount = 0;

        const token = defineDependency<string>("RETRY_AFTER_ERROR_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            factoryCallCount++;
            if (factoryCallCount === 1) {
              throw new Error("First attempt failed");
            }
            return "success on retry";
          },
        });

        container.registerProvider(provider);

        // 最初の解決は失敗
        await expect(container.resolve(token)).rejects.toThrow("First attempt failed");
        expect(factoryCallCount).toBe(1);

        // 再解決は成功
        const result = await container.resolve(token);
        expect(result).toBe("success on retry");
        expect(factoryCallCount).toBe(2);
      });

      test("エラー発生時にキャッシュが正しくクリアされる", async () => {
        let factoryCallCount = 0;

        const token = defineDependency<string>("CACHE_CLEAR_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 10));
            throw new Error("Always fails");
          },
        });

        container.registerProvider(provider);

        // 複数回エラーが発生することを確認（キャッシュされていない）
        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(1);

        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(2);

        await expect(container.resolve(token)).rejects.toThrow("Always fails");
        expect(factoryCallCount).toBe(3);
      });

      test("エラー発生中の並行解決が正しく処理される", async () => {
        let factoryCallCount = 0;
        const errorMessage = "Concurrent error test";

        const token = defineDependency<string>("CONCURRENT_ERROR_HANDLING_TOKEN");
        const provider = defineProvider(token, {
          dependencies: {},
          factory: async () => {
            factoryCallCount++;
            await new Promise((resolve) => setTimeout(resolve, 15));
            throw new Error(errorMessage);
          },
        });

        container.registerProvider(provider);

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
      });
    });
  });

  describe("開発時チェック機能", () => {
    describe("validateAllDependencies", () => {
      test("全ての依存関係が正常に解決できる場合はエラーが発生しない", async () => {
        const token1 = defineDependency<string>("VALID_TOKEN_1");
        const token2 = defineDependency<number>("VALID_TOKEN_2");
        const token3 = defineDependency<{ value: string }>("VALID_TOKEN_3");

        container.registerValue(token1, "test");
        container.registerValue(token2, 42);

        const provider3 = defineProvider(token3, {
          dependencies: { str: token1, num: token2 },
          factory: ({ str, num }) => ({ value: `${str}-${num}` }),
        });
        container.registerProvider(provider3);

        await expect(container.validateAllDependencies()).resolves.not.toThrow();
      });

      test("一部の依存関係が解決できない場合はエラーメッセージをまとめて表示", async () => {
        const validToken = defineDependency<string>("VALID_TOKEN");
        const invalidToken1 = defineDependency<string>("INVALID_TOKEN_1");
        const invalidToken2 = defineDependency<number>("INVALID_TOKEN_2");

        container.registerValue(validToken, "valid");

        const invalidProvider1 = defineProvider(invalidToken1, {
          dependencies: { missing: defineDependency<string>("MISSING_DEP") },
          factory: ({ missing }) => missing,
        });

        const invalidProvider2 = defineProvider(invalidToken2, {
          dependencies: {},
          factory: () => {
            throw new Error("Factory error");
          },
        });

        container.registerProvider(invalidProvider1);
        container.registerProvider(invalidProvider2);

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error; // 他のエラーはそのまま投げる
          }
          expect(error.message).toContain("Dependency validation failed");
          expect(error.message).toContain("INVALID_TOKEN_1");
          expect(error.message).toContain("INVALID_TOKEN_2");
          expect(error.message).toContain("No provider for MISSING_DEP");
          expect(error.message).toContain("Factory error");
        }
      });

      test("循環依存がある場合もエラーメッセージに含まれる", async () => {
        const tokenA = defineDependency<{ name: string }>("CIRCULAR_A");
        const tokenB = defineDependency<{ name: string }>("CIRCULAR_B");

        const providerA = defineProvider(tokenA, {
          dependencies: { b: tokenB },
          factory: ({ b }) => ({ name: `A-${b.name}` }),
        });

        const providerB = defineProvider(tokenB, {
          dependencies: { a: tokenA },
          factory: ({ a }) => ({ name: `B-${a.name}` }),
        });

        container.registerProvider(providerA);
        container.registerProvider(providerB);

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error; // 他のエラーはそのまま投げる
          }
          expect(error.message).toContain("Dependency validation failed");
          expect(error.message).toContain("CIRCULAR_A");
          expect(error.message).toContain("Circular dependency detected");
        }
      });

      test("オーバーライドされた依存関係も検証対象に含まれる", async () => {
        const token = defineDependency<string>("OVERRIDE_VALIDATION_TOKEN");

        container.registerValue(token, "original");

        // エラーを起こすオーバーライド
        const errorProvider = defineProvider(token, {
          dependencies: {},
          factory: () => {
            throw new Error("Override error");
          },
        });
        container.overrideProvider(errorProvider);

        await expect(container.validateAllDependencies()).rejects.toThrow();

        try {
          await container.validateAllDependencies();
        } catch (error) {
          if (!(error instanceof Error)) {
            throw error; // 他のエラーはそのまま投げる
          }
          expect(error.message).toContain("OVERRIDE_VALIDATION_TOKEN");
          expect(error.message).toContain("Override error");
        }
      });

      test("登録されていない依存関係は検証対象外", async () => {
        const registeredToken = defineDependency<string>("REGISTERED_TOKEN");
        container.registerValue(registeredToken, "test");

        // 未登録のトークンは検証されない
        await expect(container.validateAllDependencies()).resolves.not.toThrow();
      });
    });
  });
});
