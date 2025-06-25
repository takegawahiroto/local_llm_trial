## 依存注入(Dependency Injection)の方針

### 依存注入（DI）の方針
- コンストラクタ/引数による依存注入を使用し、実装コードにはDIコンテナ関連のマーカーや実装は含めない
- インスタンス生成や依存関係の解決やコンストラクタの引数変更の影響箇所を単一箇所に集約するために、
  カスタムDIコンテナを使用することも可能。DIコンテナの利用は必須ではない。

### DIコンテナを使用しない依存注入

- メリット: 標準言語機能のみのため、わかりやすい。型安全
- デメリット: インスタンス生成のコードが分散し、変更時に影響範囲が広がる可能性がある(関数などでwrapすると多少は改善される)

```typescript
type Plugin = {
  someOp: () => Promise<void>;
};

const somePlugin: Plugin = {
  someOp: async () => { /* 実装 */ },
};
return new UserUseCaseImpl(
  somePlugin,
  new DrizzlePgUserRepository(transactionManager.txAdapter),
);
```

### DIコンテナの使用

カスタムDIコンテナを使用場合は`packages/shared/src/di.ts`も利用可能

- メリット: インスタンス生成・引数の管理が単一箇所に集約され、依存関係の変更が容易になる
- デメリット: DIコンテナのAPIの学習コスト・遅延評価となるため、ランタイムエラーとなる

#### DIコンテナの利用方法
deps.tsなどを作成して、依存解決のためのトークンを定義し、利用可能な実装を提供する。
```typescript
import { defineDependency, defineProvider } from "@repo/shared";

// 外部から注入されるべき依存の宣言
type Plugin = {
  someOp: () => Promise<void>;
};
export const plugin = defineDependency<Plugin>("User.Plugin");


const usecaseToken = defineDependency<UserUseCase>("User.UseCase");

// 依存の提供元を宣言: 命名は`xxxProvider`
export const userUseCaseProvider = defineProvider(usecaseToken, {
  dependencies: { transactionManager, plugin },
  factory: ({ transactionManager, plugin }) => {
    return new UserUseCaseImpl(
      transactionManager,
      new DrizzlePgUserRepository(transactionManager.txAdapter),
    );
  },
});

// 登録を容易に行うための関数
export const registerUserUseCase = (container: Container, args: { plugin: Plugin }) => {
  container.registerValue(plugin, args.plugin);
  container.registerProvider(userUseCaseProvider);
};
```

#### DIコンテナの初期化/インスタンス利用
```typescript
import { drizzle } from "drizzle-orm/node-postgres";

import { DIContainer } from "../shared";
import { registerUserModule } from "./user/deps";
import { registerDrizzlePgTransactionManager } from "@/infra/db-drizzle-pg/transaction";

const config = process.env.NODE_ENV === "production" ? {
  // 本番環境の設定
} : {
  // 開発環境の設定
};
export const container = new DIContainer();
const db = drizzle(/* PostgreSQL connection */);
registerDrizzlePgTransactionManager(container, db);
registerUserModule(container, {
  plugin: {
    someOp: async () => { /* 実装 */ },
  },
});


// ユースケースの取得
import { userUseCaseProvider } from "@/usecase/deps";
import { container } from "../shared/di";
const userUseCase = await container.resolve(userUseCaseProvider);
```
