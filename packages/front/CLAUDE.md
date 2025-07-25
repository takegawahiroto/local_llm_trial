# フロントエンドパッケージ (packages/front)

## 1. プロジェクト概要

このパッケージは、React + TanStack Router を使用したフロントエンドアプリケーションです。ユーザー認証、プロファイル管理、検索機能を提供するSPAを構築しています。

### 役割と責任
- ユーザーインターフェースの提供
- APIサーバーとの通信とデータ表示
- クライアントサイドルーティングの管理
- TailwindCSSによるレスポンシブデザインの実装

### 他パッケージとの関係性
- `@repo/api`: API エンドポイントの型定義を共有し、Honoクライアントでサーバーと通信
- APIサーバー（localhost:3000）へのプロキシ通信を行い、同一オリジン認証を使用

## 2. ファイル構成

```
packages/front/
├── README.md                    # パッケージ概要
├── package.json                 # 依存関係とスクリプト定義
├── tsconfig.json               # TypeScript設定
├── vite.config.ts              # Vite設定（ビルドツール・プロキシ設定）
├── index.html                  # エントリーポイントHTML
├── dist/                       # ビルド成果物ディレクトリ
├── public/                     # 静的ファイル
└── src/
    ├── main.tsx                # アプリケーションエントリーポイント
    ├── styles.css              # グローバルCSS
    ├── reportWebVitals.ts      # パフォーマンス測定
    ├── api-client.ts           # APIクライアント
    ├── routeTree.gen.ts        # TanStack Routerの自動生成ルートツリー
    ├── components/             # 再利用可能コンポーネント
    │   ├── EditUserForm.tsx    # ユーザー編集フォーム
    │   └── Header.tsx          # ヘッダーコンポーネント
    └── routes/                 # ページコンポーネント
        ├── __root.tsx          # ルートレイアウト
        ├── index.tsx           # ホームページ
        ├── edit.tsx            # ユーザー編集ページ
        └── search.tsx          # 検索ページ
```

## 3. 技術スタック

### フロントエンドフレームワーク・ライブラリ
- **React 19.0.0**: UIライブラリ
- **TanStack Router 1.121.2**: 型安全なクライアントサイドルーティング
- **TailwindCSS 4.0.6**: ユーティリティファーストCSSフレームワーク

### 通信・状態管理
- **Hono Client**: 型安全なAPI通信（`@repo/api`との型共有）
- **同一オリジン認証**: Basic認証をクッキーベースで管理

### 開発ツール・ビルドツール
- **Vite 6.1.0**: 高速ビルドツール・開発サーバー
- **TypeScript 5.7.2**: 型安全性
- **@vitejs/plugin-react**: React JSX変換
- **@tanstack/router-plugin**: ルートの自動生成

### テストツール（設定済み・未活用）
- **Vitest 3.0.5**: テストランナー
- **@testing-library/react 16.2.0**: Reactコンポーネントテスト

### パフォーマンス測定
- **web-vitals 4.2.4**: Core Web Vitals測定

## 4. 開発タスク

### パッケージ固有のコマンド
```bash
# 開発サーバー起動（ポート5173）
npm run dev
npm run start

# 本番ビルド（TypeScriptコンパイル + Viteビルド + APIパッケージへの成果物コピー）
npm run build

# プレビューサーバー起動
npm run serve
```

### Turboコマンドでの実行
```bash
# 開発サーバー起動
turbo dev --filter @repo/front

# ビルド実行
turbo build --filter @repo/front

# 型チェック・リント実行
turbo check --filter @repo/front
```

### プロキシ設定
開発時は Vite の proxy 機能により `/api` パスを `localhost:3000` に転送してAPI通信を行います。

## 5. テスト

### テストファイルの状況
現在、テストファイルは存在せず、`package.json`の`test`スクリプトもコメントアウトされています。

### テスト環境設定
以下のテストライブラリがdevDependenciesに含まれており、テスト環境は準備済み：
- Vitest: テストランナー
- @testing-library/react: Reactコンポーネントテスト
- jsdom: DOM環境

### テスト対象（想定）
- **コンポーネントテスト**: Header、EditUserFormなどのUIコンポーネント
- **ルーティングテスト**: ページ遷移とルートパラメータの処理
- **API通信テスト**: api-client.tsのAPI呼び出し関数

### テスト方針（推奨）
- コンポーネントはPropsに基づいた描画とユーザーインタラクションをテスト
- API通信はモック化してレスポンス処理をテスト
- ルーティングは実際のナビゲーション動作をテスト

### テストから除外するもの
- TanStack Routerの内部実装（外部ライブラリのため）
- Viteのビルド処理（ビルドツール設定のため）
- パフォーマンス測定の詳細実装（web-vitalsライブラリ依存のため）
