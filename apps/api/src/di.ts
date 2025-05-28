export type DependencyToken<T> = symbol & { readonly __type: T };

export function defineDependency<T>(description: string): DependencyToken<T> {
  return Symbol(description) as DependencyToken<T>;
}

export type DependencyImplementation<T, Deps extends Record<string, DependencyToken<any>>> = {
  factory: (args: { [P in keyof Deps]: Deps[P]["__type"] }) => T;
  scope?: "transient" | "singleton";
  dependencies: Deps;
};

export function defineImpl<T, Deps extends Record<string, DependencyToken<any>>>(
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
    DependencyToken<any>,
    DependencyImplementation<any, Record<string, DependencyToken<any>>>
  >();
  private singletons = new Map<DependencyToken<any>, any>();

  public constructor() {}

  public register<T>(token: DependencyToken<T>, impl: DependencyImplementation<T, any>): void {
    if (this.impls.has(token)) {
      throw new Error("Token already registered");
    }
    this.impls.set(token, impl);
  }

  public resolve<T>(token: DependencyToken<T>): T {
    return this.resolveInternal(token, []);
  }

  private resolveInternal<T>(token: DependencyToken<T>, chain: DependencyToken<any>[]): T {
    if (chain.includes(token)) {
      const printable = [...chain, token]
        .map((t) => (t as symbol).description ?? "token")
        .join(" -> ");
      throw new Error(`Circular dependency detected: ${printable}`);
    }

    if (this.singletons.has(token)) {
      return this.singletons.get(token);
    }

    const impl = this.impls.get(token);
    if (!impl) {
      throw new Error(`No provider for token: ${(token as symbol).description}`);
    }

    const nextChain = [...chain, token];
    const args: Record<string, any> = {};
    for (const [name, token] of Object.entries(impl.dependencies)) {
      args[name] = this.resolveInternal(token, nextChain);
    }

    const instance = impl.factory(args);
    if (impl.scope === "singleton" || impl.scope === undefined) {
      this.singletons.set(token, instance);
    }

    return instance;
  }
}
