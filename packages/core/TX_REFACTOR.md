### 改修方針：リポジトリへのトランザクション責務移譲（方針B）

#### 目的
この改修の主な目的は、**ユースケース層をよりクリーンにし、テストを容易にすること**です。そのために、トランザクション管理の技術的な詳細をユースケース層から取り除き、データアクセス層であるリポジトリにその責務を移譲します。

これにより、以下の利点が得られます。
* **テスト容易性の向上**: ユースケースのテストでは、リポジトリのインターフェースをモックするだけで済み、トランザクションを意識する必要がなくなります。
* **関心の分離**: ユースケースは純粋なビジネスロジックに、リポジトリはデータ永続化（トランザクション管理を含む）にそれぞれ専念できます。
* **メンテナンス性の向上**: コードの見通しが良くなり、変更に強い構造になります。

#### 改修ステップ

1.  **`TransactionManager`に現在の`Tx`を取得する機能を追加**
    * **内容**: `src/shared/transaction/types.ts` の `TransactionManagerAsyncLocalStorage` クラスに、現在のトランザクションハンドルを取得する `getCurrentTx()` メソッドを追加します。
    * **理由**: リポジトリが、自身が呼び出された際のトランザクションコンテキストに自律的にアクセスできるようにするためです。

2.  **リポジトリのインターフェースを変更**
    * **内容**: 各リポジトリ（`src/user/domain/repository.ts` 等）のメソッド定義から、引数として受け取っていた `tx: Tx` を削除します。
    * **理由**: ユースケース層にトランザクションハンドル `Tx` の存在を意識させないようにするためです。

3.  **リポジトリの実装を変更**
    * **内容**:
        1.  各リポジトリ実装（`src/user/infra/drizzle-pg/user-repository.ts` 等）のコンストラクタで `TransactionManager` を受け取るように変更します。
        2.  各メソッドの内部で、まず `this.transactionManager.getCurrentTx()` を呼び出して でネイティブトランザクションを取得し、DB操作を行います。
    * **理由**: データアクセスに関する技術的な詳細（トランザクションコンテキストの解決を含む）を、リポジトリ内に完全にカプセル化するためです。

4.  **DIコンテナ（`deps.ts`）の設定を更新**
    * **内容**: 各コンテキストの `deps.ts` ファイル内で、リポジトリのインスタンスを生成するファクトリ関数を修正し、`TransactionManager` をリポジトリのコンストラクタに注入するようにします。
    * **理由**: リポジトリの新しい依存関係（`TransactionManager`）をDIコンテナに正しく解決させるためです。

5.  **ユースケースの実装をシンプル化**
    * **内容**:
        1.  ユースケース（`src/user/usecase/index.ts` 等）から `transactionManager.executeInTx(...)` の呼び出しを削除します。
        2.  `TransactionManager` への依存を削除し、コンストラクタとプロパティから取り除きます。
        3.  リポジトリのメソッドを呼び出す際に `tx` 引数を渡さないように修正します。
    * **理由**: ユースケースを、ビジネスロジックの調整役という本来の責務に専念させるためです。

6.  **アプリケーション最上位層でトランザクション境界を設定**
    * **内容**: APIコントローラーやイベントハンドラなど、ビジネスプロセスの起点となる場所で**一度だけ** `transactionManager.executeInTx(...)` を呼び出すようにします。
    * **理由**: これにより、一連のビジネスプロセス（複数のユースケース呼び出しを含む可能性があります）全体が、単一のトランザクションとして実行されることを保証します。

---

### 改修コードサンプル

`User`コンテキストの`getUser`メソッドに関連するファイルを例に、具体的な変更内容を示します。

#### 1. `src/shared/transaction/types.ts`の変更

`TransactionManagerAsyncLocalStorage`に`getCurrentTx`メソッドを追加します。

```typescript
// src/shared/transaction/types.ts

// ... (既存のコード) ...

export class TransactionManagerAsyncLocalStorage<NativeTx = unknown> implements TransactionManager {
  // ... (既存のプロパティとコンストラクタ) ...

  async executeInTx<T>(fn: (tx: TransactionHandle) => Promise<T>): Promise<T> {
    // ... (既存の実装) ...
  }
  
  // ▼▼▼ このメソッドを追加 ▼▼▼
  /**
   * 現在のトランザクションハンドルを取得します。
   * トランザクションコンテキスト外で呼び出された場合はエラーをスローします。
   */
  public getCurrentTx(): NativeTx {
    const tx = this.als.getStore();
    if (!tx) {
      throw new Error(
        "Transaction handle is not available. This method must be called within a transaction context started by 'executeInTx'.",
      );
    }
    return this.txAdapter.toNative(tx);
  }
}
```

#### 2. `src/user/domain/repository.ts`の変更

リポジトリインターフェースから `tx: Tx` を削除します。

```typescript
// src/user/domain/repository.ts

import type { UserModel, UserId } from "./model";
// Txのインポートが不要になる
// import type { Tx } from "@core/shared"; 

export interface UserRepository {
  // ...
  
  // ▼▼▼ tx引数を削除 ▼▼▼
  getUserById: (userId: UserId) => Promise<UserModel | null>;
  
  // ... 他のメソッドも同様に修正 ...
  saveUser: (user: UserModel) => Promise<void>;
  // ...
}
```

#### 3. `src/user/infra/drizzle-pg/user-repository.ts`の変更

`TransactionManager`に依存し、`getCurrentTx`を内部で呼び出すようにします。

```typescript
// src/user/infra/drizzle-pg/user-repository.ts

import type { TransactionAdapter } from "@core/shared";
// ▼▼▼ TransactionManagerAsyncLocalStorageをインポート ▼▼▼
import type { 
  TransactionManagerAsyncLocalStorage,
  DrizzlePgTransaction 
} from "@core/shared/transaction/drizzle-pg"; 
import { UserId, UserModel } from "../../domain/model";
import type { UserRepository } from "../../domain/repository";
import { users } from "./schema";

export class DrizzleUserRepository implements UserRepository {
  // ▼▼▼ コンストラクタの引数を変更 ▼▼▼
  constructor(
    private readonly transactionManager: TransactionManagerAsyncLocalStorage<DrizzlePgTransaction>,
    private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>
  ) {}

  // ...

  // ▼▼▼ メソッドシグネチャと実装を変更 ▼▼▼
  async getUserById(userId: UserId): Promise<UserModel | null> {
    try {
      // 内部で現在のトランザクションを取得
      const txHandle = this.transactionManager.getCurrentTx();
      const transaction = this.txAdapter.toNative(txHandle);

      const result = await transaction
        .select()
        .from(users)
        .where(eq(users.id, userId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      // ... (後続の処理は同じ) ...
    } catch (error) {
      throw new Error("Failed to get user by ID", { cause: error });
    }
  }

  // ... 他のメソッドも同様に修正 ...
}
```

#### 4. `src/user/deps.ts`の変更

リポジトリ生成時に`TransactionManager`を注入します。（※サンプルでは簡潔にするため、リポジトリを直接newしていますが、実際にはProviderを定義することになります）

```typescript
// src/user/deps.ts
// ... (imports) ...

export const userUseCaseProvider = {
  token: useCaseToken,
  drizzlePg: defineProvider(useCaseToken, {
    dependencies: {
      drizzlePgTransactionManager: drizzlePgTransactionManager.token,
    },
    factory: ({ drizzlePgTransactionManager }) => {
      // ▼▼▼ リポジトリ生成時にTransactionManagerを渡す ▼▼▼
      const userRepo = new DrizzleUserRepository(
        drizzlePgTransactionManager, // TransactionManagerを渡す
        drizzlePgTransactionManager.txAdapter
      );

      const authService = new UserAuthServiceImpl();

      // ▼▼▼ UseCaseのコンストラクタ引数からTransactionManagerを削除 ▼▼▼
      return new UserUseCaseImpl(userRepo, authService);
    },
  }),
};
```

#### 5. `src/user/usecase/index.ts`の変更

ユースケースからトランザクション管理のロジックを完全に削除します。

```typescript
// src/user/usecase/index.ts

// ▼▼▼ TransactionManager と throwIfCustomError のインポートが不要になる場合がある ▼▼▼
// import { throwIfCustomError, type TransactionManager } from "@core/shared"; 
import { type UserId, UserModel, type UserModelInput } from "../domain/model";
import type { UserRepository } from "../domain/repository";
// ... (他のimport) ...

export class UserUseCaseImpl implements UserUseCase {
  // ▼▼▼ TransactionManagerへの依存を削除 ▼▼▼
  constructor(
    private readonly userRepo: UserRepository,
    private readonly userAuthService: UserAuthService
  ) {}
  
  // ...

  // ▼▼▼ getUserの実装をシンプルに ▼▼▼
  async getUser(userId: UserId): Promise<UserProfile | null> {
    try {
      // executeInTxの呼び出しも、Txの引き渡しも不要
      return this.userRepo.getUserById(userId);
    } catch (error) {
      // throwIfCustomError(error); // エラーハンドリングは必要に応じて
      throw new Error("Failed to get user", { cause: error });
    }
  }
  
  // ... 他のメソッドも同様に修正 ...
}
```

以上のステップで、責務が明確化され、よりテストしやすく堅牢なアーキテクチャにリファクタリングできます。
