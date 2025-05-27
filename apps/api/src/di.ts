export type Token<T> = symbol & { readonly __type?: T };

export function createToken<T>(description: string): Token<T> {
  return Symbol(description) as Token<T>;
}

export type ValueProvider<T> = { useValue: T };
export type FactoryProvider<T> = {
  useFactory: (c: DIContainer) => T;
  scope?: 'transient' | 'singleton'
};
export type Provider<T> = ValueProvider<T> | FactoryProvider<T>;

export class DIContainer {
  private providers = new Map<Token<any>, Provider<any>>();
  private singletons = new Map<Token<any>, any>();

  public constructor(private readonly parent?: DIContainer) { }

  public createChild(): DIContainer {
    return new DIContainer(this);
  }

  public register<T>(token: Token<T>, provider: Provider<T>): void {
    if (this.providers.has(token)) {
      throw new Error('Token already registered');
    }
    this.providers.set(token, provider);
  }

  public resolve<T>(token: Token<T>): T {
    return this.resolveInternal(token, [], this);
  }

  private resolveInternal<T>(
    token: Token<T>,
    chain: Token<any>[],
    origin: DIContainer,
  ): T {
    if (chain.includes(token)) {
      const printable = [...chain, token]
        .map(t => (t as symbol).description ?? 'token')
        .join(' -> ');
      throw new Error(`Circular dependency detected: ${printable}`);
    }

    if (this.singletons.has(token)) {
      return this.singletons.get(token);
    }

    const provider = this.providers.get(token);
    if (!provider) {
      if (this.parent) {
        return this.parent.resolveInternal(token, chain, origin);
      }
      throw new Error(`No provider for token: ${(token as symbol).description}`);
    }

    /* ValueProvider */
    if ('useValue' in provider) {
      return provider.useValue;
    }

    /* Factory / Singleton */
    const nextChain = [...chain, token];
    const proxy = Object.create(origin) as DIContainer;
    proxy.resolve = <U>(t: Token<U>) => origin.resolveInternal(t, nextChain, origin);

    const instance = provider.useFactory(proxy);
    if (provider.scope === 'singleton' || provider.scope === undefined) {
      this.singletons.set(token, instance);
    }

    return instance;
  }
}

export type DepObj = Record<string, Token<any>>;

export type DepTypes<O extends DepObj> = {
  [K in keyof O]: O[K] extends Token<infer T> ? T : never;
};

/**
 * provide
 *  container : 登録先
 *  token     : 提供するサービスのトークン
 *  opts.deps : { 名前: Token } 形式の依存リスト
 *  opts.factory : ({ 名前: 解決済み依存 } ) => 実装
 *  opts.scope   : 'singleton' | 'transient' (省略時 transient)
 */
export function provide<
  R,
  Deps extends DepObj
>(
  container: DIContainer,
  token: Token<R>,
  opts: {
    deps: Deps;
    factory: (d: DepTypes<Deps>) => R;
    scope?: 'singleton' | 'transient';
  }
) {
  container.register(token, {
    scope: opts.scope,
    useFactory: c => {
      const resolved: Partial<DepTypes<Deps>> = {};

      (Object.keys(opts.deps) as Array<keyof Deps>).forEach(k => {
        resolved[k] = c.resolve(opts.deps[k]);
      });

      return opts.factory(resolved as DepTypes<Deps>);
    }
  });
}
