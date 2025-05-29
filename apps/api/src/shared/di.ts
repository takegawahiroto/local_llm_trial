/**
 * 依存性注入（DI）コンテナの実装
 * 
 * このモジュールは型安全な依存性注入システムを提供します。基本的な使用パターン：
 * 
 * 1. 依存関係トークンの定義
 *    - defineDependency()で型付きトークンを作成
 *    - トークンは型情報を保持し、実行時の識別子として機能
 * 
 * 2. 実装の定義
 *    - defineImpl()で依存関係とファクトリ関数を指定
 *    - 依存関係は他のトークンへの参照として表現
 * 
 * 3. コンテナでの解決
 *    - DIContainer.registerImpl()で実装を登録
 *    - DIContainer.resolve()で依存関係グラフを自動解決
 *    - 循環依存の検出とシングルトンライフサイクル管理を自動実行
 * 
 * 例：
 * ```
 * const dbToken = defineDependency<Database>("Database");
 * const serviceToken = defineDependency<Service>("Service");
 * 
 * const serviceImpl = defineImpl(serviceToken, {
 *   dependencies: { db: dbToken },
 *   factory: ({ db }) => new ServiceImpl(db)
 * });
 * 
 * container.registerValue(dbToken, new Database());
 * container.registerImpl(serviceImpl);
 * const service = container.resolve(serviceToken); // 依存関係が自動注入される
 * ```
 */

export type DependencyToken<T> = symbol & { readonly __type: T };

/**
 * 型安全な依存関係トークンを作成
 * 
 * トークンは実行時の識別子として機能し、TypeScriptの型システムを通じて
 * 依存関係の型安全性を保証します。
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
 * 
 * 登録された実装定義に基づいて依存関係グラフを構築し、
 * 要求されたトークンに対応するインスタンスを自動生成します。
 * 
 * 主な機能：
 * - 依存関係の自動解決：必要な依存関係を再帰的に解決
 * - 循環依存の検出：無限ループを防ぐための安全機構
 * - シングルトン管理：一度生成されたインスタンスの再利用
 */
export class DIContainer {
  private impls = new Map<
    DependencyToken<unknown>,
    // biome-ignore lint/suspicious/noExplicitAny: 個別メソッドでは型変数が使われておりunknown, Recordなどでは代替え出来ないため
    DependencyImplementation<unknown, any>
  >();
  private singletons = new Map<DependencyToken<unknown>, unknown>();

  public registerValue<T>(token: DependencyToken<T>, value: T): void {
    this.impls.set(token, {
      dependencies: {},
      factory: () => value,
    });
  }

  public registerImpl<T, Deps extends Record<string, DependencyToken<unknown>>>(
    impl: ReturnType<typeof defineImpl<T, Deps>>,
  ): void {
    if (this.impls.has(impl.token)) {
      throw new Error("Token already registered");
    }
    this.impls.set(impl.token, impl.implementation);
  }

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
