export type DependencyToken<T> = symbol & { readonly __type: T };

export function defineDependency<T>(description: string): DependencyToken<T> {
  return Symbol(description) as DependencyToken<T>;
}

export type DependencyImplementation<T, Deps extends Record<string, DependencyToken<unknown>>> = {
  factory: (args: { [P in keyof Deps]: Deps[P]["__type"] }) => T;
  // scope?: "transient" | "singleton";
  dependencies: Deps;
};

export function defineImpl<T, Deps extends Record<string, DependencyToken<unknown>>>(
  token: DependencyToken<T>,
  implementation: DependencyImplementation<T, Deps>,
) {
  return {
    token: token,
    implementation,
  };
}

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
