/**
 * 依存性注入（DI）コンテナの実装
 *
 * このモジュールは型安全な依存性注入システムを提供します。基本的な使用パターン：
 *
 * 1. 依存関係トークンの定義
 *    - コンテナへ依存登録・解決を一意に型安全に行うためのもの
 *    - defineDependency()で型付きトークンを作成する
 *
 * 2. 実装の定義
 *    - 利用側が依存の生成方法の詳細を直接知らなくても使えるようにするもの
 *    - defineImpl()で依存関係とファクトリ関数を指定して作成し、コンテナを初期化する際に登録して利用する。
 *    - 同一のトークンに対して、複数の実装を提供することも可能。この場合は、コンテナ初期化時に選択を行う。
 *
 * 3. コンテナへの登録・解決
 *    - コンテナへのオブジェクト登録。以下いずれかの方法で行う
 *      - DIContainer.registerImpl()でdefineImpl()で定義した実装を登録
 *      - DIContainer.registerValue()でトークンと対応するインスタンスを登録
 *    - DIContainer.resolve()でトークンに対応するインスタンスを取得
 *    - resolve()は依存関係を自動的に解決し、必要なインスタンスを生成することが可能。(ただし循環依存はエラーとなる)
 *
 * 例：
 * ```typescript: xxx/module.ts
 * // データベースクライアントを依存として宣言
 * export const db = defineDependency<Database>("Database"); // 外部から登録してもらう必要があるためexportする
 * export const config = defineDependency<Config>("Config"); // 外部から登録してもらう必要があるためexportする
 *
 * // サービスインターフェースの実装リストを定義
 * const serviceToken = defineDependency<Service>("Service"); // serviceが保持するのでexportなし
 * export const service = {
 *   token: serviceToken,
 *   serviceImpl1: defineImpl(serviceToken, {
 *     dependencies: { db },
 *     factory: ({ db }) => new ServiceImpl1(db)
 *   }),
 *   serviceImpl2: defineImpl(serviceToken, {
 *     dependencies: { db },
 *     factory: ({ db }) => new ServiceImpl2(db)
 *   });
 * }
 * ```
 *
 * ```typescript: xxx/main.ts
 *
 * // DIコンテナの初期化と依存関係の登録
 * const container = new DIContainer();
 * container.registerValue(db, new Database());
 * container.registerImpl(service.serviceImpl1) // serviceImpl1を登録
 * // container.registerImpl(service.serviceImpl2) // serviceImpl2を使いたい場合はこちらを利用する
 * ...
 * ```
 *
 * ```typescript: handler.ts
 *
 * // 依存関係の解決と使用
 * app.get("/endpoint", (req, res) => {
 *   const container = ...; // DIコンテナのインスタンスを取得
 *   const service = container.resolve(service); // serviceImpl1が返される, 型はService = defineDependency()に渡した型
 *   ...
 * });
 * ```
 */

/**
 * 依存関係トークン型
 */
export type DependencyToken<T> = symbol & { readonly __type: T };

/**
 * 型安全な依存関係トークンを作成
 *
 * トークンは実行時の識別子として機能し、TypeScriptの型システムを通じて
 * 依存関係の型安全性を保証します。
 *
 * @param description - トークンの説明。循環依存時のデバッグ用、同じ文字列を指定しても別々のトークンが生成されます。
 * @return 依存関係トークン
 */
export function defineDependency<T>(description: string): DependencyToken<T> {
  return Symbol(description) as DependencyToken<T>;
}

/**
 * 依存関係の実装定義
 *
 * ファクトリ関数と依存関係のマッピングを組み合わせることで、
 * DIコンテナが自動的に依存関係を解決してインスタンスを生成できます。
 */
export type DependencyImplementation<T, Deps extends Record<string, DependencyToken<unknown>>> = {
  factory: (args: { [P in keyof Deps]: Deps[P]["__type"] }) => T;
  // scope?: "transient" | "singleton";
  dependencies: Deps;
};

/**
 * 依存関係実装の定義を作成
 *
 * トークンと実装を関連付けることで、DIコンテナが解決時に
 * 適切なファクトリ関数を呼び出せるようになります。
 */
export function defineImpl<T, Deps extends Record<string, DependencyToken<unknown>>>(
  token: DependencyToken<T>,
  implementation: DependencyImplementation<T, Deps>,
) {
  return {
    token: token,
    implementation,
  };
}

/**
 * 依存性注入コンテナ
 */
export class DIContainer {
  private impls = new Map<
    DependencyToken<unknown>,
    // biome-ignore lint/suspicious/noExplicitAny: 個別メソッドでは型変数が使われておりunknown, Recordなどでは代替え出来ないため
    DependencyImplementation<unknown, any>
  >();
  private singletons = new Map<DependencyToken<unknown>, unknown>();

  /**
   * 既存のインスタンスをトークンに直接登録
   *
   * @param token - 登録するトークン
   * @param value - トークンに対応するインスタンス
   */
  public registerValue<T>(token: DependencyToken<T>, value: T): void {
    this.impls.set(token, {
      dependencies: {},
      factory: () => value,
    });
  }

  /**
   * 依存関係を持つ実装をコンテナに登録
   *
   * defineImpl()で定義された実装定義をコンテナに登録します。
   * 登録された実装は、resolve時に依存関係が自動的に注入されて
   * インスタンス化されます。同一トークンの重複登録はエラーとなります。
   *
   * @param impl - 登録する実装定義
   * @throws エラー - 同一トークンが既に登録されている場合
   */
  public registerImpl<T, Deps extends Record<string, DependencyToken<unknown>>>(
    impl: ReturnType<typeof defineImpl<T, Deps>>,
  ): void {
    if (this.impls.has(impl.token)) {
      throw new Error("Token already registered");
    }
    this.impls.set(impl.token, impl.implementation);
  }

  /**
   * トークンに対応するインスタンスを解決・取得
   *
   * 指定されたトークンに対応するインスタンスを取得します。
   * 依存関係がある場合は再帰的に解決され、必要なすべての依存関係が
   * 注入された状態でインスタンスが返されます。一度解決されたインスタンスは
   * シングルトンとしてキャッシュされ、以降の呼び出しでは同じインスタンスが返されます。
   *
   * @param token - 解決したい依存関係のトークン
   * @return トークンに対応するインスタンス
   */
  public resolve<T>(token: DependencyToken<T> | { token: DependencyToken<T> }): T {
    let tk: DependencyToken<T>;
    if (typeof token === "object" && "token" in token) {
      tk = token.token;
    } else {
      tk = token;
    }
    return this.resolveInternal(tk, []);
  }

  private resolveInternal<T>(token: DependencyToken<T>, chain: DependencyToken<unknown>[]): T {
    if (chain.includes(token)) {
      const printable = [...chain, token]
        .map((t) => (t as symbol).description ?? "token")
        .join(" -> ");
      throw new Error(`Circular dependency detected: ${printable}`);
    }

    if (this.singletons.has(token)) {
      return this.singletons.get(token) as T;
    }

    const impl = this.impls.get(token);
    if (!impl) {
      throw new Error(`No provider for token: ${(token as symbol).description}`);
    }

    const nextChain = [...chain, token];
    const args: Record<string, unknown> = {};
    for (const [name, token] of Object.entries(impl.dependencies)) {
      args[name] = this.resolveInternal(token as DependencyToken<unknown>, nextChain);
    }

    const instance = impl.factory(args);
    //if (impl.scope === "singleton") {
    this.singletons.set(token, instance);
    //}

    return instance as T;
  }
}
