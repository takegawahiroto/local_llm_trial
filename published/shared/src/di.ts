/**
 * ================================================================
 * DIContainer - API改善版
 * ================================================================
 *
 * `defineDependency` と `defineProvider` を廃止し、コンテナのメソッドで
 * 登録とトークン取得を同時に行うようにAPIをシンプルにしました。
 *
 * ─────────────────────────────────────────────
 * 基本的な使い方
 *
 * ```typescript
 * const container = new DIContainer();
 *
 * // 依存の登録: `register` を呼び出すとトークンが返る
 * const dbToken = container.register({
 *   key: "DB", // デバッグ用の識別文字列
 *   factory: () => new DatabaseImpl(),
 * });
 * // tokenを事前に宣言することも可能
 * // const dbToken = DIContainer.defineDependency<Database>("DB");
 * // container.register({ key: dbToken, factory: () => new DatabaseImpl() });
 *
 * // 依存の登録 (他の依存を利用): 返却されたトークンを `dependencies` に渡す
 * const serviceToken = container.register({
 * key: "SERVICE",
 * dependencies: { db: dbToken },
 * factory: async ({ db }) => new ServiceImpl(db),
 * });
 *
 * // 既存インスタンスの登録
 * const config = { port: 8080 };
 * const configToken = container.registerConst(config, "AppConfig");
 *
 * // 依存の解決: 登録時に返されたトークンを渡す
 * const serviceInstance = await container.resolve(serviceToken);
 *
 * // 依存の再利用: 同じコンテナにトークンを渡せば同じインスタンスが返る
 * const serviceInstance2 = await container.resolve(serviceToken);
 * console.assert(serviceInstance === serviceInstance2);
 * ```
 *
 * ─────────────────────────────────────────────
 * Tips / Patterns
 *
 * - テストで一部依存だけ差し替えたい: `overrideConst` や `override` を利用
 * ```typescript
 * // core パッケージで登録されたDBトークンをインポートする想定
 * import { dbToken } from "./registry";
 *
 * // テスト用のモックを登録
 * container.overrideConst(dbToken, new MockDatabase());
 *
 * // ...テスト実行...
 *
 * container.clearOverrides(); // オーバーライドをクリア
 * ```
 *
 * ================================================================
 * 設計上の決定
 * - スコープはシングルトン固定
 * - 毎回 new が欲しい場合は「ファクトリ関数を依存として注入」する
 * - factory は同期／非同期どちらも許容
 * - resolve() は常に Promise で返す
 **/
import { createLogger } from "./logging.js";

const logger = createLogger("DIContainer");

export type DependencyToken<T> = symbol & { readonly __type?: T };
export type DependencyMap = Record<string, DependencyToken<unknown>>;

export type ResolvedDependencies<T extends DependencyMap> = {
  [K in keyof T]: T[K] extends DependencyToken<infer U> ? U : never;
};

interface DependencyProvider<T, Deps extends DependencyMap> {
  readonly dependencies: Deps;
  readonly factory: (
    args: { [K in keyof Deps]: Deps[K] extends DependencyToken<infer U> ? U : never },
  ) => T | Promise<T>;
}

/* ────────────────────────────── */
/* Error classes */
/* ────────────────────────────── */
export class NoProviderError extends Error {
  constructor(
    public readonly token: DependencyToken<unknown>,
    public readonly chain: symbol[],
  ) {
    super(
      `No provider for ${(token as symbol).description}. chain=${[...chain, token].map((s) => s.description).join(" -> ")}`,
    );
  }
}

export class CircularDependencyError extends Error {
  constructor(public readonly chain: symbol[]) {
    super(`Circular dependency detected:${chain.map((s) => s.description).join(" -> ")}`);
  }
}

/* ────────────────────────────── */
/* Container */
/* ────────────────────────────── */

type AnyProvider = DependencyProvider<unknown, DependencyMap>;

export class DIContainer {
  /* registered providers (incl. registerConst) */
  private providers = new Map<DependencyToken<unknown>, AnyProvider>();

  /* singleton instances or "constructing" Promise<T> */
  private singletons = new Map<DependencyToken<unknown>, unknown>();

  /* test overrides */
  private overrides = new Map<DependencyToken<unknown>, AnyProvider>();

  /* ----- registration ----- */

  public static defineDependency<T>(key: string | DependencyToken<T>): DependencyToken<T> {
    // トークンを生成して返す
    if (typeof key === "symbol") {
      // 既にシンボルが渡された場合はそのまま返す
      return key as DependencyToken<T>;
    }
    return Symbol(key) as DependencyToken<T>;
  }

  /**
   * 値（既存インスタンス）をシングルトンとして登録します。
   * ジェネリクスで抽象型 <T> を指定することで、型安全性を確保します。
   *
   * @param value 登録する値。指定した型 T に代入可能である必要があります。
   * @param key デバッグ用の識別文字列 (任意)
   * @returns 依存解決に利用できるトークン
   */
  public registerConst<T>(key: string | DependencyToken<T>, value: T): DependencyToken<T> {
    const token = DIContainer.defineDependency<T>(key);
    this.assertNotRegistered(token);
    this.providers.set(token, {
      dependencies: {},
      factory: () => value,
    });
    return token;
  }

  /**
   * 依存関係を持つプロバイダーを登録します。
   * ジェネリクスで抽象型 <T> を指定することで、型安全性を確保します。
   *
   * @param config 登録設定。factoryの返り値は指定した型 T に代入可能である必要があります。
   * @returns 依存解決に利用できるトークン
   */
  public register<T, Deps extends DependencyMap>(config: {
    key: string | DependencyToken<T>;
    dependencies?: Deps;
    factory: (
      args: { [K in keyof Deps]: Deps[K] extends DependencyToken<infer U> ? U : never },
    ) => T | Promise<T>;
  }): DependencyToken<T> {
    const token = DIContainer.defineDependency<T>(config.key);
    this.assertNotRegistered(token);
    this.providers.set(token, {
      dependencies: config.dependencies ?? ({} as Deps),
      // biome-ignore lint/suspicious/noExplicitAny: Type erasure required for generic factory function storage
      factory: config.factory as any,
    });
    return token;
  }

  private assertNotRegistered<T>(token: DependencyToken<T>) {
    if (this.providers.has(token)) {
      throw new Error(`Token already registered: ${token.toString()}`);
    }
  }

  /* ----- override (test / hot-swap) ----- */

  /**
   * 登録済みの依存をテスト用の値で上書きします。
   */
  public overrideConst<T>(token: DependencyToken<T>, value: T): void {
    logger.trace(`Overriding value for token: ${token.toString()}`);
    this.overrides.set(token, {
      dependencies: {},
      factory: () => value,
    });
    // オーバーライド時は既存のシングルトンをクリア
    this.singletons.delete(token);
  }

  /**
   * 登録済みの依存をテスト用のProviderで上書きします。
   */
  public override<T, Deps extends DependencyMap>(
    token: DependencyToken<T>,
    providerConfig: {
      dependencies?: Deps;
      factory: (
        args: { [K in keyof Deps]: Deps[K] extends DependencyToken<infer U> ? U : never },
      ) => T | Promise<T>;
    },
  ): void {
    logger.trace(`Overriding provider for token: ${token.description}`);
    this.overrides.set(token, {
      dependencies: providerConfig.dependencies ?? ({} as Deps),
      // biome-ignore lint/suspicious/noExplicitAny: Type erasure required for generic factory function storage
      factory: providerConfig.factory as any,
    });
    // オーバーライド時は既存のシングルトンをクリア
    this.singletons.delete(token);
  }

  /**
   * 全てのオーバーライドをクリアします。
   */
  public clearOverrides(): void {
    // オーバーライドされていたトークンのシングルトンをクリア
    for (const token of this.overrides.keys()) {
      this.singletons.delete(token);
    }
    this.overrides.clear();
  }

  /* ----- resolve ----- */

  /**
   * トークンからインスタンスを取得します。依存を自動的にたどり再帰的に解決します。
   *
   * @param token 登録時に返された DependencyToken
   * @return 依存解決されたインスタンス
   * @throws NoProviderError トークンに対応するプロバイダーが見つからない場合
   * @throws CircularDependencyError 循環依存が検出された場合
   */
  public async resolve<T>(token: DependencyToken<T>): Promise<T> {
    return this._resolveInternal(token, []);
  }

  private async _resolveInternal<T>(
    token: DependencyToken<T>,
    chain: DependencyToken<unknown>[],
  ): Promise<T> {
    logger.trace(`Resolving token: ${(token as symbol).description}`);
    /* 循環検出 */
    if (chain.includes(token)) {
      throw new CircularDependencyError([...chain, token].map((t) => t as symbol));
    }

    /* 既に生成済み or 生成中？ */
    const cached = this.singletons.get(token);
    if (cached !== undefined) {
      return cached instanceof Promise ? await cached : (cached as T);
    }

    /* provider lookup (override > normal) */
    const provider = this.overrides.get(token) ?? this.providers.get(token);
    if (!provider) {
      throw new NoProviderError(
        token,
        chain.map((t) => t as symbol),
      );
    }

    /* 生成中 Promise を先にキャッシュして race を防止 */
    const constructing = (async () => {
      try {
        const nextChain = [...chain, token];
        const args: Record<string, unknown> = {};
        for (const [k, depTok] of Object.entries(provider.dependencies)) {
          args[k] = await this._resolveInternal(depTok, nextChain);
        }
        const inst = await provider.factory(args);
        this.singletons.set(token, inst); // 完成したら実体へ置換
        logger.trace(`Resolved token: ${(token as symbol).description}`);
        return inst;
      } catch (err) {
        console.error(`Error resolving token: ${(token as symbol).description}`, err);
        this.singletons.delete(token); // 失敗したら削除し再試行可
        throw err;
      }
    })();

    this.singletons.set(token, constructing);
    return (await constructing) as T;
  }

  /**
   * 複数のトークンを一度に解決します。
   * 各トークンは依存関係を持つことができます。
   *
   * @param container DIContainer インスタンス
   * @param tokens 解決するトークンのオブジェクト
   * @return 各トークンに対応する解決済みインスタンスのオブジェクト
   */
  // biome-ignore lint/suspicious/noExplicitAny: 型推論に利用
  public async resolveAll<T extends Record<string, DependencyToken<any>>>(tokens: T) {
    const results = {} as {
      [K in keyof T]: T[K] extends DependencyToken<infer U> ? U : never;
    };
    for (const [name, token] of Object.entries(tokens)) {
      const resolved = await this.resolve(token);
      results[name as keyof T] = resolved;
    }
    return results;
  }

  /* ----- lifecycle ----- */

  /**
   * 開発時用：登録されている全ての依存関係の解決を試行し、エラーがあればまとめて報告します。
   *
   * @throws Error 依存関係の解決に失敗した場合、全てのエラーをまとめたメッセージを含むエラー
   */
  public async validateAllDependencies(): Promise<void> {
    const allTokens = new Set([...this.providers.keys(), ...this.overrides.keys()]);

    const errors: Array<{ token: DependencyToken<unknown>; error: Error }> = [];

    for (const token of allTokens) {
      try {
        await this.resolve(token);
      } catch (error) {
        errors.push({
          token,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    if (errors.length > 0) {
      const errorMessages = errors.map(({ token, error }) => {
        const tokenName = (token as symbol).description || "Unknown";
        return `  - ${tokenName}: ${error.message}`;
      });

      throw new Error(
        `Dependency validation failed. Found ${errors.length} error(s):\n${errorMessages.join("\n")}`,
      );
    }
  }
}

/**
 * 関数の一部引数をバインドして新しい関数を返します。
 **/
export const bindPartial = <D extends Record<string, unknown>, T, R>(
  func: (args: T) => R,
  deps: D & Partial<T>,
) => {
  return (input: Omit<T, keyof D>) => {
    return func({ ...deps, ...input } as T);
  };
};

/**
 * 関数の一部引数をバインドした結果の関数型を返却するユーティリティ
 */
export type BoundedFunction<
  // biome-ignore lint/suspicious/noExplicitAny: 型推論に利用
  F extends (args: any) => any,
  K extends keyof Parameters<F>[0],
> = (args: Omit<Parameters<F>[0], K> & Partial<Pick<Parameters<F>[0], K>>) => ReturnType<F>;

/**
 * Usecase関数のように{ input: ... }を受け取る関数に対して、
 * その他の依存をバインドした結果の関数型を返却するユーティリティ
 */
export type BoundedUsecase<
  // biome-ignore lint/suspicious/noExplicitAny: 型推論に利用
  F extends (args: any) => any,
> = (args: Pick<Parameters<F>[0], "input"> & { input: Parameters<F>[0]["input"] }) => ReturnType<F>;
