export type Token<T> = symbol & { readonly __type?: T };

export function createToken<T>(description: string): Token<T> {
	return Symbol(description) as Token<T>;
}

export type ValueProvider<T> = { useValue: T };
export type FactoryProvider<T> = {
	useFactory: (c: DIContainer) => T;
	scope?: "transient" | "singleton";
};
export type Provider<T> = ValueProvider<T> | FactoryProvider<T>;

// 複数実装をサポートするプロバイダー型
export type ImplementationProvider<T> = {
	implementations: Record<string, ValueProvider<T> | FactoryProvider<T>>;
	default: string;
};

export type ExtendedProvider<T> = Provider<T> | ImplementationProvider<T>;

// モジュール関連の型定義
export type ModuleProvider<T = any> = {
	token: Token<T>;
} & ExtendedProvider<T>;

export type Module<
	Exports extends Record<string, Token<any>> = Record<string, Token<any>>,
> = {
	providers: ModuleProvider[];
	exports: Exports;
};

export type ModuleRegistrationOptions = {
	implementations?: Record<Token<any>, string>;
};

// モジュール設定の型安全性を確保
export type ModuleImplementationConfig<M extends Module> = {
	[K in M["providers"][number] as K["token"]]: K extends {
		implementations: infer I;
	}
		? I extends Record<string, any>
			? keyof I
			: never
		: never;
};

// 部分的な設定も許可
export type PartialModuleConfig<M extends Module> = Partial<
	ModuleImplementationConfig<M>
>;

// createModule関数
export function createModule<
	Exports extends Record<string, Token<any>>,
>(config: {
	providers: ModuleProvider[];
	exports: Exports;
}): Module<Exports> {
	return config;
}

export class DIContainer {
	private providers = new Map<Token<any>, Provider<any>>();
	private singletons = new Map<Token<any>, any>();

	public constructor() {}

	public register<T>(token: Token<T>, provider: Provider<T>): void {
		if (this.providers.has(token)) {
			throw new Error("Token already registered");
		}
		this.providers.set(token, provider);
	}

	// モジュール登録メソッド
	public registerModule(
		module: Module,
		options?: ModuleRegistrationOptions,
	): void {
		for (const moduleProvider of module.providers) {
			const { token, ...providerConfig } = moduleProvider;

			if ("implementations" in providerConfig) {
				// 複数実装がある場合
				const selectedImpl =
					options?.implementations?.[token] || providerConfig.default;
				const selectedProvider = providerConfig.implementations[selectedImpl];

				if (!selectedProvider) {
					throw new Error(
						`Implementation '${selectedImpl}' not found for token ${(token as symbol).description}. ` +
							`Available: ${Object.keys(providerConfig.implementations).join(", ")}`,
					);
				}

				this.register(token, selectedProvider);
			} else {
				// 単一実装の場合
				this.register(token, providerConfig as Provider<any>);
			}
		}
	}

	// 実装選択肢を取得するヘルパーメソッド
	public getAvailableImplementations(
		module: Module,
		token: Token<any>,
	): string[] {
		const provider = module.providers.find((p) => p.token === token);
		if (provider && "implementations" in provider) {
			return Object.keys(provider.implementations);
		}
		return [];
	}

	public resolve<T>(token: Token<T>): T {
		return this.resolveInternal(token, []);
	}

	private resolveInternal<T>(token: Token<T>, chain: Token<any>[]): T {
		if (chain.includes(token)) {
			const printable = [...chain, token]
				.map((t) => (t as symbol).description ?? "token")
				.join(" -> ");
			throw new Error(`Circular dependency detected: ${printable}`);
		}

		if (this.singletons.has(token)) {
			return this.singletons.get(token);
		}

		const provider = this.providers.get(token);
		if (!provider) {
			throw new Error(
				`No provider for token: ${(token as symbol).description}`,
			);
		}

		/* ValueProvider */
		if ("useValue" in provider) {
			return provider.useValue;
		}

		/* Factory / Singleton */
		const nextChain = [...chain, token];
		const proxy = Object.create(this) as DIContainer;
		proxy.resolve = <U>(t: Token<U>) => this.resolveInternal(t, nextChain);

		const instance = provider.useFactory(proxy);
		if (provider.scope === "singleton" || provider.scope === undefined) {
			this.singletons.set(token, instance);
		}

		return instance;
	}
}
