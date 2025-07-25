# @repo/tests

## 1. プロジェクト概要

### パッケージの役割と責任
- モノレポ全体のアプリケーション結合テストを実行
- フロントエンドアプリケーションの実際のユーザーフローをテスト
- APIサーバーとフロントエンドの連携動作を検証

### このパッケージが何を提供するか
- Playwrightを使用したブラウザベースのE2Eテスト
- 複数のサーバー（API、Python API）を並行起動してのテスト環境構築
- 統合テストの自動化とCI/CD対応

### 他のパッケージとの関係性
- **@repo/api**: メインAPIサーバーの動作確認対象
- **@repo/python-api**: Python APIサーバーの動作確認対象
- **@repo/front**: フロントエンドアプリケーションの実際の動作をテスト

## 2. ファイル構成

```
packages/tests/
├── package.json          # パッケージ設定、依存関係定義
├── run-test.ts          # テスト実行メインスクリプト（サーバー起動＋テスト実行）
├── src/
│   └── integ-front.test.ts  # フロントエンドE2Eテストケース
├── tsconfig.json        # TypeScript設定
└── vitest.config.ts     # Vitest + Playwright設定
```

### 各主要ファイルの役割
- **run-test.ts**: APIサーバー群を並行起動し、ready状態を待ってからテスト実行
- **integ-front.test.ts**: 実際のブラウザでユーザー操作をシミュレートするテストケース

## 3. 技術スタック

### フレームワーク・ライブラリ
- **Playwright**: ブラウザ自動化とE2Eテスト
- **Vitest**: テストランナー（Playwrightとの統合）
- **TypeScript**: 型安全なテストコード

### 依存パッケージ
- `@playwright/test`: Playwrightテストユーティリティ
- `playwright`: ブラウザ自動化コア
- `concurrently`: 複数プロセス並行実行
- `wait-on`: サーバー起動待機

### ビルドツール・開発ツール
- **Vitest**: テスト実行とブラウザ環境設定

## 4. 開発タスク

### パッケージ固有の開発コマンド
```bash
# テスト実行（本番モード）
pnpm test

# デバッグモード（サーバー出力も表示）
pnpm test:debug
```

### turboコマンドでの実行例
```bash
# testsパッケージのみテスト実行
turbo test --filter @repo/tests
```
