# @pkshatechnology/ags-swe-zod-typed-api パッケージ

## プロジェクト概要

### パッケージの役割と責任
Zodスキーマを使用した型安全なRPC（Remote Procedure Call）API生成ライブラリ。TypeScriptとPythonエコシステム間の型安全性を保ちながら、強力に型付けされたクライアントとサーバーを自動生成する。

### このパッケージが何を提供するか
- **契約優先のAPI開発**: Zodスキーマで一度定義すれば、複数のプラットフォーム向けに型安全なクライアント・サーバーを自動生成
- **マルチターゲットコード生成**: Python HTTPクライアント、Python CLIクライアント、FastAPIサーバー、Hono.js統合を生成
- **言語間型安全性**: ZodスキーマからPydanticモデルを生成し、TypeScript↔Python間での型の整合性を保証
- **多様なデプロイメント対応**: HTTPサーバー、CLIツール、FastAPIバックエンドなど様々な形態に対応

### 他のパッケージとの関係性
- 外部公開パッケージとして `@pkshatechnology/ags-swe-zod-typed-api` で利用される
- `packages/api` (Hono.js) や `packages/python-api` (FastAPI) との統合を想定
- モノレポ内の他パッケージから独立して動作する汎用ライブラリ

## ファイル構成

```
published/zod-typed-api/
├── package.json                    # パッケージ設定（catalog依存関係管理）
├── src/
│   ├── index.ts                   # メインエクスポート（typed-api.tsを再エクスポート）
│   ├── typed-api.ts               # コア実装（784行）- API生成・クライアント作成の全機能
│   ├── typed-api.test.ts          # 包括的テストスイート（871行）
│   └── test-data/                 # 統合テスト用フィクスチャ
│       ├── fastapi/               # FastAPI統合テスト用データ
│       └── python-client/         # Pythonクライアントテスト用データ
├── dist/                          # コンパイル済みTypeScript出力
├── tsconfig.json                  # TypeScript設定（ES2022, NodeNextモジュール）
├── vitest.config.ts               # テスト設定（15s timeout）
└── node_modules/                  # 依存パッケージ
```

### 各主要ファイルの役割
- **typed-api.ts**: `createRpcEndpoint`関数と全ての型定義、コード生成ロジックを含む
- **typed-api.test.ts**: ユニットテスト、統合テスト、言語間通信テストを包含
- **test-data/**: テンプレート化されたテストフィクスチャで動的変数置換に対応

## 技術スタック

### 使用しているフレームワーク・ライブラリ
- **zod**: スキーマ定義とバリデーション（コア）
- **zod-to-json-schema**: ZodスキーマをJSON Schemaに変換
- **@anatine/zod-mock**: スキーマからモックデータ生成
- **Node.js built-ins**: HTTPサーバー、ファイルシステム、子プロセス

### 生成コードの依存関係
- **Python**: Pydantic v2、requests、FastAPI、uvicorn
- **TypeScript**: Hono.js（オプショナル統合）

### 開発ツール
- **TypeScript**: ES2022ターゲット、Node.js ESMモジュール
- **Vitest**: テストフレームワーク（Node.js環境）
- **外部ツール**: `uvx` と `datamodel-code-generator` によるPythonコード生成

## 開発タスク

### パッケージ固有の開発コマンド
```bash
# 開発（型チェック + ウォッチ）
turbo dev --filter @pkshatechnology/ags-swe-zod-typed-api

# ビルド
turbo build --filter @pkshatechnology/ags-swe-zod-typed-api

# テスト実行
turbo test --filter @pkshatechnology/ags-swe-zod-typed-api

# リント・フォーマット・型チェック
turbo check --filter @pkshatechnology/ags-swe-zod-typed-api
```

### 開発時に必要な手順
1. **外部ツール要件**: `uvx` と `datamodel-code-generator` がシステムにインストール済みであること
2. **Python環境**: テスト実行時に仮想環境が自動作成されるため、`uv`が利用可能であること
3. **ポート管理**: 統合テスト時に動的ポート割り当てを使用

## テスト

### テストファイルの場所と構成
- **メインテスト**: `src/typed-api.test.ts` (871行)
- **テストデータ**: `src/test-data/` 配下のフィクスチャ
- **実行環境**: 一時ディレクトリを使用した分離されたテスト環境

### テスト対象の説明
1. **ユニットテスト**: コア機能、バリデーション、エラーハンドリング
2. **統合テスト**: HTTPサーバー ↔ クライアント間通信
3. **コード生成テスト**: Python/FastAPIコード生成と実行可能性の検証
4. **言語間テスト**: 生成されたPythonクライアントがTypeScriptサーバーを呼び出す
5. **実実行テスト**: 生成コードを分離プロセスで実行し実際の動作を検証

### テスト方針・モック化の考え方
- **実環境重視**: モック化よりも実際のHTTPサーバー起動とプロセス間通信でテスト
- **言語間検証**: TypeScriptで定義したスキーマがPythonで正しく動作することを実証
- **テンプレートシステム**: 変数置換により動的なテストケース生成

### テストから除外するもの
- **外部ツールのインストール**: `uvx` や `datamodel-code-generator` の可用性は前提条件
- **ネットワーク依存**: 実際の外部APIとの通信テストは含まない
- **プラットフォーム固有**: Linux/macOS/Windows間の動作差異は想定外