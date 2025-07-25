# Python - Node.js 相互運用ガイド

このドキュメントでは、プロジェクトにおけるPythonとNode.js間の相互運用に関する規約とアーキテクチャを説明します。

## 概要

### 推奨アーキテクチャ

- **状態管理**: データベースなどの永続化層へのアクセスはNode.jsアプリケーションのみが行う
- **Python側の設計**: Python側は極力ステートレスに保ち、処理に必要な情報はすべてNode.jsから受け取る
- **データ取得**: Python側で動的なデータ取得やデータ更新が必要な場合は、Node.jsアプリケーションを経由して取得する
- **トランスポート**: HTTP/RESTによる通信を使用

### システム構成図

```mermaid
graph LR
    subgraph "Node.js Application"
        API[Hono API]
        UC[Usecase Layer]
        DB[(Database)]
        UC --> DB
    end
    
    subgraph "Python Application"
        ALGO[Algorithm Service]
        FAST[FastAPI Server]
    end
    
    API -->|HTTP Request| FAST
    FAST --> ALGO
    ALGO -->|HTTP Request| API
```

## 1. Node.js → Python
PythonAPIをそのまま外部公開せずに、Node.jsアプリケーションと連携して機能提供を行う場合は、以下の手順で実装を行います。
PythonAPIをそのまま公開する場合は、通常のPythonアプリケーション開発になるため本ドキュメントでは扱いません。

### 追加する層と役割

1. **ポート層** (`packages/core/src/ports/`)
   - PythonAPIのインターフェース定義

2. **インフラ層** (`packages/core/src/infra/`)
   - ポートとして定義したインターフェースの具体的な実装
   - PythonAPIを実際に呼び出す実装
   - モック実装（テスト用）

3. **ユースケース層**
   - ポート(インターフェース)を依存として受け取り、Pythonサービスを利用

### 実装方法

APIの数が少なく・IF変更頻度が低い場合は、上記のアーキテクチャを手動で実装することも可能です。
数が多い場合やパラメータの変更頻度が高い場合は、共通ライブラリ `@pkshatechnology/ags-swe-zod-typed-api` を使用することで、型安全なAPI定義とクライアント・サーバーの自動生成が可能です。このライブラリは以下の機能を提供します：

- zodスキーマからTypeScript型の自動生成
- HTTPクライアントの自動生成
- FastAPIサーバーテンプレートの自動生成
- モッククライアントの自動生成


### 共通ライブラリを用いた実装手順

1. **ポート定義** (`packages/core/src/ports/algo-api.ts`)
   ```typescript
   import { createRpcEndpoint, type TypedAPIClient } from "@pkshatechnology/ags-swe-zod-typed-api";
   import { z } from "zod";

   export const algoApiEndpoint = createRpcEndpoint({
     search: {
       description: "Search",
       input: z.object({
         query: z.string().min(1, "Query must not be empty"),
         limit: z.number().min(1).max(100).default(10),
         offset: z.number().min(0).default(0),
       }),
       output: z.object({
         results: z.array(
           z.object({
             id: z.string(),
             title: z.string(),
             description: z.string().optional(),
           }),
         ),
       }),
     },
   });

   // 以下をポート(インターフェース)として依存などで利用する
   export type AlgoApiClient = TypedAPIClient<ReturnType<typeof algoApiEndpoint.schemas>>;

   // スクリプトとして実行した際に、Node.js → Python: FastAPIテンプレートを生成
   if ((import.meta as unknown as { main: boolean }).main) {
     (async () => {
       await algoApiEndpoint.generateFastApi(
         join(
           execSync("git rev-parse --show-toplevel").toString().trim(),
           "packages",
           "python-api",
           "python_api",
         ),
       );
    })();
   }
   ```

3. **インフラ層でのクライアント実装** (`packages/core/src/infra/algo-api/algo-api.ts`)
   ```typescript
   import { type AlgoApiClient, algoApiEndpoint } from "../../ports/algo-api.js";

   // 実APIクライアント
   export const createAlgoApiClient = (baseUrl: string): AlgoApiClient => {
     return algoApiEndpoint.toApiClient({
       endpoint: baseUrl,
     });
   };

   // モッククライアント（テスト用）
   export const createMockAlgoApiClient = (): AlgoApiClient => {
     return algoApiEndpoint.toMockApiClient();
   };
   ```

4. **ユースケースでの利用** (`packages/core/src/usecase/search.ts`)
   ```typescript
   export const searchDocuments = async ({
     input,
     algoApiClient,  // ポートを依存として受け取る
     ...deps
   }: {
     input: SearchInput,
     algoApiClient: AlgoApiClient,
   }) => {
     // Python APIを呼び出し
     const result = await algoApiClient.request("search", {
       query: input.query,
       limit: input.limit,
       offset: input.offset,
     });
     
     return result.results;
   };
   ```

5. **Python側の実装** (FastAPIテンプレートから生成されたコードを元に実装)
   ```python
   from .generated.rpc.router import router
   from .generated.rpc.models import SearchInput, SearchOutput
   
   @router.search
   async def search(input: SearchInput) -> SearchOutput:
       # アルゴリズムの実装
       results = perform_search(
           query=input.query,
           limit=input.limit,
           offset=input.offset
       )
       
       return SearchOutput(results=results)
   ```

## 2. Python → Node.js

Python側からNode.js APIを呼び出す場合、Node.js側でAPIを定義し、Pythonクライアントを自動生成します。

### 実装手順

1. **API定義** (`packages/core/src/api-for-python.ts`)
   ```typescript
   import { createRpcEndpoint } from "@pkshatechnology/ags-swe-zod-typed-api";
   import { z } from "zod";

   export const apiForPython = createRpcEndpoint({
     getUser: {
       description: "Get user by ID",
       input: z.object({
         id: z.string().min(1, "User ID must not be empty"),
       }),
       output: z
         .object({
           id: z.string(),
           name: z.string().optional(),
           icon: z.string().optional(),
         })
         .nullable(),
     },
   });
   ```

2. **Pythonクライアント生成**
   ```typescript
   await apiForPython.generatePythonClient({
     outputPath: join(
       execSync("git rev-parse --show-toplevel").toString().trim(),
       "packages",
       "python-api",
       "python_api",
       "generated",
       "internal_api_client.py",
     ),
   });
   ```

3. **APIハンドラのバインド** (`packages/core/src/api.ts`)
   ```typescript
   const apiForPythonApp = await apiForPython
     .toServerGenerator({
       getUser: async (input) => {
         const user = await getUser({
           input: { userId: input.id },
           ...deps,
         });
         return user;
       },
     })
     .toHonoApp();
   
   app.route("/internal/rpc", apiForPythonApp);
   ```

## 実装ガイドライン

### Node.js側の実装

1. **ポート定義**
   - `packages/core/src/ports/`ディレクトリに配置
   - zodスキーマを使用して入出力を厳密に定義
   - 生成されるクライアントの型定義をエクスポート

2. **インフラ層実装**
   - `packages/core/src/infra/`ディレクトリに配置
   - 実APIクライアントとモッククライアントの両方を提供
   - 環境に応じて切り替え可能にする

### Python側の実装

1. **FastAPIサーバー**
   - 自動生成されたテンプレートをベースに実装
   - ビジネスロジックは別モジュールに分離
   - ステートレスな設計を維持

2. **Node.js APIクライアント**
   - 自動生成されたクライアントを使用
   - 必要に応じてリトライやエラーハンドリングを追加

## コード生成コマンド

### FastAPIテンプレート生成（Node.js → Python）
```bash
turbo build --filter @repo/core
node packages/core/dist/ports/algo-api.js
```

### Pythonクライアント生成（Python → Node.js）
```bash
turbo build --filter @repo/core
node packages/core/dist/api-for-python.js
```

## 実装例

### Node.js → Python: 検索機能の実装

共通ライブラリを使用した完全な実装例：

1. **依存関係の設定** (`packages/core/src/config.ts`)
   ```typescript
   export const createDependencies = (config: Config) => {
     const algoApiClient = config.useMockAlgoApi
       ? createMockAlgoApiClient()
       : createAlgoApiClient(config.algoApiUrl);
     
     return {
       algoApiClient,
       // 他の依存関係...
     };
   };
   ```

2. **APIハンドラでの利用** (`packages/api/src/index.ts`)
   ```typescript
   app.post("/search", async (c) => {
     const input = await c.req.json();
     const results = await searchDocuments({
       input,
       ...deps,
     });
     return c.json({ results });
   });
   ```

### Python → Node.js: ユーザー情報取得

```python
from .generated.internal_api_client import InternalApiClient

client = InternalApiClient(base_url="http://localhost:3000/internal/rpc")

# ユーザー情報を取得
user = await client.get_user(id="user123")
if user:
    print(f"User name: {user.name}")
```

## ベストプラクティス

1. **エラーハンドリング**
   - API定義にエラーレスポンスの型を含める
   - 適切なHTTPステータスコードを返す
   - エラーメッセージは構造化して返す

2. **パフォーマンス**
   - バッチ処理用のエンドポイントを用意
   - 大量データの場合はストリーミングを検討
   - 適切なタイムアウト設定

3. **セキュリティ**
   - 内部API用のエンドポイントは適切に保護
   - 入力値の検証を厳密に行う
   - センシティブな情報はログに出力しない

4. **テスト**
   - モッククライアントを使用した単体テスト
   - 実際のPythonサーバーを使用した統合テスト
   - エンドツーエンドテストの実装

