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
export type DependencyToken<T> = symbol & {
    readonly __type?: T;
};
/**
 * 依存を宣言するためのトークンを定義するヘルパー関数。
 *
 * descriptionが同一でも呼び出し毎に異なるトークンが生成されます。
 * 同一の型を持つ別のトークンを定義することも可能。
 *
 * @param description デバッグ用の識別文字列
 * @returns 新しい DependencyToken
 */
export declare function defineDependency<T>(description: string): DependencyToken<T>;
export type DependencyMap = Record<string, DependencyToken<unknown>>;
export interface DependencyProvider<T, Deps extends DependencyMap> {
    readonly dependencies: Deps;
    readonly factory: (args: {
        [K in keyof Deps]: Deps[K] extends DependencyToken<infer U> ? U : never;
    }) => T | Promise<T>;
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
export declare function defineProvider<T, Deps extends DependencyMap>(token: DependencyToken<T>, provider: DependencyProvider<T, Deps>): {
    token: DependencyToken<T>;
    provider: DependencyProvider<T, Deps>;
};
export declare class NoProviderError extends Error {
    readonly token: DependencyToken<unknown>;
    readonly chain: symbol[];
    constructor(token: DependencyToken<unknown>, chain: symbol[]);
}
export declare class CircularDependencyError extends Error {
    readonly chain: symbol[];
    constructor(chain: symbol[]);
}
export declare class DIContainer {
    private providers;
    private singletons;
    private overrides;
    /**
     * 値（既存インスタンス）をシングルトンとして登録します。
     */
    registerValue<T>(token: DependencyToken<T>, value: T): void;
    /**
     * Provider を登録します。
     */
    registerProvider<T, Deps extends DependencyMap>(def: ReturnType<typeof defineProvider<T, Deps>>): void;
    private assertNotRegistered;
    overrideValue<T>(token: DependencyToken<T>, value: T): void;
    overrideProvider<T, Deps extends DependencyMap>(def: ReturnType<typeof defineProvider<T, Deps>>): void;
    clearOverrides(): void;
    /**
     * トークンからインスタンスを取得します。依存を自動的にたどり再帰的に解決します。
     *
     * @param tok DependencyToken または { token: DependencyToken<T> } の形式
     * @return 依存解決されたインスタンス
     * @throws NoProviderError トークンに対応するプロバイダーが見つからない場合
     * @throws CircularDependencyError 循環依存が検出された場合
     */
    resolve<T>(tok: DependencyToken<T> | {
        token: DependencyToken<T>;
    }): Promise<T>;
    private _resolveInternal;
    /**
     * 生成済みシングルトンのうち dispose() を実装するものを順に呼び出します。
     */
    disposeAll(): Promise<void>;
    /**
     * 開発時用：登録されている全ての依存関係の解決を試行し、エラーがあればまとめて報告します。
     *
     * @throws Error 依存関係の解決に失敗した場合、全てのエラーをまとめたメッセージを含むエラー
     */
    validateAllDependencies(): Promise<void>;
}
