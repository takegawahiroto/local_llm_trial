/**
 *   ─────────────────────────────────────────────
 *   基本的な使い方
 *
 *   ```typescript
 *   // 依存の宣言
 *   const db = defineDependency<Database>("DB");
 *   const service = defineDependency<Service>("SERVICE");
 *
 *   // 依存の提供元(プロバイダー)の定義
 *   const dbProvider = defineProvider(db, {
 *     dependencies: {},
 *     factory: () => new DatabaseImpl(),
 *   });
 *   const serviceProvider = defineProvider(service, {
 *    dependencies: { db },
 *    factory: async ({ db }) => new ServiceImpl(db),
 *   });
 *
 *   // DIコンテナの初期化/登録
 *   const container = new DIContainer();
 *   container.registerProvider(serviceProvider);
 *   container.registerProvider(dbProvider);
 *
 *   // 依存の解決: 依存を辿って自動的にインスタンスを生成
 *   const serviceInstance = await container.resolve(service);
 *
 *   // 依存の再利用: 同じコンテナにトークンを渡せばば同じインスタンスが返る
 *   const serviceInstance2 = await container.resolve(service);
 *   console.assert(serviceInstance === serviceInstance2);
 *   ```
 *
 *   ─────────────────────────────────────────────
 *   Tips / Patterns
 *
 *   - 毎回 新しいオブジェクトがほしい: ファクトリ関数を依存として登録し呼び出す
 *   ```typescript
 *   const uidTok = defineDependency<() => string>("UID_FACTORY");
 *   container.registerValue(uidTok, () => crypto.randomUUID());
 *
 *   const uidFactory = await container.resolve(uidTok);
 *   const uid = uidFactory(); // 毎回新しいUIDが生成される
 *   ```
 *
 *   - リクエストスコープでのみ有効な依存オブジェクトを使いたい: AsyncLocalStorage を利用
 *   ```typescript
 *   import { AsyncLocalStorage } from "node:async_hooks";
 *   // コンテキスト型を定義
 *   interface Ctx { requestId: string }
 *   const alsTok = defineDependency<AsyncLocalStorage<Ctx>>("ALS");
 *   container.registerValue(alsTok, new AsyncLocalStorage<Ctx>());
 *
 *   // ミドルウェアなど
 *   const als = await container.resolve(alsTok);
 *   als.run({ requestId: "12345" }, () => { ...; next() });
 *
 *   // 個別のハンドラでの値の利用
 *   const als = await container.resolve(alsTok);
 *   const ctx = als.getStore();
 *   if (ctx) {
 *    console.log(`Request ID: ${ctx.requestId}`);
 *   }
 *   ```
 *
 *   - 同じ型に対して複数のインスタンスを使いたい: トークンを分けるか、配列などにする
 *   ```typescript
 *   interface Plugin { name: string; version: string; callback: () => void; }
 *   ///// トークンを分けるパターン: 利用箇所が静的に分かれており、個別に解決したいケース
 *   const plugin1Tok = defineDependency<Plugin>("PLUGIN_1");
 *   const plugin2Tok = defineDependency<Plugin>("PLUGIN_2");
 *   container.registerValue(plugin1Tok, { name: "plugin1", version: "1.0", callback: () => console.log("Plugin 1") });
 *   container.registerValue(plugin2Tok, { name: "plugin2", version: "1.1", callback: () => console.log("Plugin 2") });
 *
 *   // 個別に解決
 *   const plugin1 = await container.resolve(plugin1Tok);
 *   const plugin2 = await container.resolve(plugin2Tok);
 *
 *
 *   ///// 配列パターン: 任意個数のインスタンスを利用したいケース
 *   const plugins = defineDependency<Plugin[]>("PLUGINS");
 *
 *   container.registerValue(plugins, [
 *    { name: "plugin1", version: "1.0", callback: () => console.log("Plugin 1") },
 *    { name: "plugin2", version: "1.1", callback: () => console.log("Plugin 2") },
 *   ]);
 *   const pluginList = await container.resolve(plugins);
 *   ```
 *
 *   - テストで一部依存だけ差し替えたい: overrideValue() を利用
 *   ```typescript
 *   const dbTok = defineDependency<Database>("DB");
 *   container.registerValue(dbTok, new RealDatabase());
 *   // テスト用のモックを登録
 *   container.overrideValue(dbTok, new MockDatabase());
 *   // ...テスト実行...
 *   container.clearOverrides(); // オーバーライドをクリア
 *   ```
 *
 *   ================================================================
 *   設計上の決定
 *   - スコープはシングルトン固定
 *     - 毎回 new が欲しい場合は「ファクトリ関数を依存として注入」する
 *   - factory は同期／非同期どちらも許容
 *     - resolve() は常に Promise で返す
 **/

import { createLogger } from "./logging.js";

const logger = createLogger("DIContainer");

export type DependencyToken<T> = symbol & { readonly __type?: T };

/**
 * 依存を宣言するためのトークンを定義するヘルパー関数。
 *
 * descriptionが同一でも呼び出し毎に異なるトークンが生成されます。
 * 同一の型を持つ別のトークンを定義することも可能。
 *
 * @param description デバッグ用の識別文字列
 * @returns 新しい DependencyToken
 */
export function defineDependency<T>(description: string): DependencyToken<T> {
  return Symbol(description) as DependencyToken<T>;
}

export type DependencyMap = Record<string, DependencyToken<unknown>>;

export interface DependencyProvider<T, Deps extends DependencyMap> {
  readonly dependencies: Deps;
  readonly factory: (
    args: { [K in keyof Deps]: Deps[K] extends DependencyToken<infer U> ? U : never },
  ) => T | Promise<T>;
}

/**
 * 依存の提供元(Provider)を定義するためのヘルパー関数。
 *
 * 同一の依存トークンに対して複数のProviderを定義することも可能です。
 * DIContainerには同一のトークンに対して1つのProviderのみ登録が可能。
 *
 * @param token   提供対象となるトークン
 * @param provider 依存関係 & factory
 */
export function defineProvider<T, Deps extends DependencyMap>(
  token: DependencyToken<T>,
  provider: DependencyProvider<T, Deps>,
) {
  return { token, provider };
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
  /* registered providers (incl. registerValue) */
  private providers = new Map<DependencyToken<unknown>, AnyProvider>();

  /* singleton instances or "constructing" Promise<T> */
  private singletons = new Map<DependencyToken<unknown>, unknown>();

  /* test overrides */
  private overrides = new Map<DependencyToken<unknown>, AnyProvider>();

  /* ----- registration ----- */

  /**
   * 値（既存インスタンス）をシングルトンとして登録します。
   */
  public registerValue<T>(token: DependencyToken<T>, value: T): void {
    this.assertNotRegistered(token);
    logger.trace(`Registering value for token: ${(token as symbol).description}`);
    this.providers.set(token, {
      dependencies: {},
      factory: () => value,
    });
  }

  /**
   * Provider を登録します。
   */
  public registerProvider<T, Deps extends DependencyMap>(
    def: ReturnType<typeof defineProvider<T, Deps>>,
  ): void {
    this.assertNotRegistered(def.token);
    logger.trace(`Registering provider for token: ${(def.token as symbol).description}`);
    this.providers.set(def.token, def.provider as AnyProvider);
  }

  private assertNotRegistered<T>(token: DependencyToken<T>) {
    if (this.providers.has(token)) {
      throw new Error(`Token already registered: ${(token as symbol).description}`);
    }
  }

  /* ----- override (test / hot-swap) ----- */

  public overrideValue<T>(token: DependencyToken<T>, value: T): void {
    this.overrides.set(token, {
      dependencies: {},
      factory: () => value,
    });
    // オーバーライド時は既存のシングルトンをクリア
    this.singletons.delete(token);
  }

  public overrideProvider<T, Deps extends DependencyMap>(
    def: ReturnType<typeof defineProvider<T, Deps>>,
  ): void {
    this.overrides.set(def.token, def.provider as AnyProvider);
    // オーバーライド時は既存のシングルトンをクリア
    this.singletons.delete(def.token);
  }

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
   * @param tok DependencyToken または { token: DependencyToken<T> } の形式
   * @return 依存解決されたインスタンス
   * @throws NoProviderError トークンに対応するプロバイダーが見つからない場合
   * @throws CircularDependencyError 循環依存が検出された場合
   */
  public async resolve<T>(tok: DependencyToken<T> | { token: DependencyToken<T> }): Promise<T> {
    let token: DependencyToken<T>;
    if (typeof tok === "symbol") {
      token = tok;
    } else {
      token = tok.token;
    }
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
   * 生成済みシングルトンのうち dispose() を実装するものを順に呼び出します。
   */
  public async disposeAll(): Promise<void> {
    for (const entry of this.singletons.values()) {
      const inst = await entry;
      if (inst && typeof (inst as Disposable).dispose === "function") {
        await (inst as Disposable).dispose();
      }
    }
    this.singletons.clear();
  }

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

interface Disposable {
  dispose(): void | Promise<void>;
}
