# AGS SWEアプリケーションサンプルリポジトリ

サンプルアプリケーション開発プロジェクト。アプリケーション開発の基本的な構造とベストプラクティスを示すモノレポジトリです。

## 概要

詳細な概要については [docs/OVERVIEW.md](docs/OVERVIEW.md) を参照してください。

- **目的**: アプリケーション開発の基本的な構造とパターンの実践例
- **主要機能**: ユーザ認証、ユーザプロファイル管理
- **アーキテクチャ**: オニオンアーキテクチャを採用したマイクロサービス構成

- **使用技術**:
  - バックエンド: Nodejs (Hono) / Python (FastAPI)
  - フロントエンド: React SPA (TanStack Router / Vite)
  - インフラ: AWS CDK
  - テスト: Vitest / Pytest

## Claude Code

プロジェクトでは開発を効率化するためのClaude Codeコマンドを提供しています：

### 利用可能なカスタムコマンド

- **`/update-overview`**: `docs/OVERVIEW.md`を最新状態に更新
  ```bash
  /update-overview [追加の指示]
  ```

- **`/update-package-claudemd <path/to/package>`**: 各パッケージのCLAUDE.mdを作成・更新
  ```bash
  /update-package-claudemd packages/core
  ```

- **`/develop-lite <開発内容>`**: 1パッケージに収まる簡単な開発・修正作業
  ```bash
  /develop-lite ユーザー検索機能の追加
  ```

- **`/develop-tdd <開発内容>`**: TDD手法による開発作業を実行
  ```bash
  /develop-tdd ユーザー認証機能の実装

  ```

### MCP (Model Context Protocol) 設定

プロジェクトは以下のMCPサーバーを設定しています：

- **context7**: 外部ライブラリの最新情報取得
- **playwright**: ブラウザ自動化・E2Eテスト

設定ファイル: [.mcp.json](.mcp.json)

## 参考資料

- **[docs/OVERVIEW.md](docs/OVERVIEW.md)**: プロジェクト概要と全体構成
- **[docs/CODING_CONVENSIONS.md](docs/CODING_CONVENSIONS.md)**: コーディング規約とアーキテクチャガイド
- **[docs/PYTHON_INTEROP.md](docs/PYTHON_INTEROP.md)**: Python連携に関するドキュメント
- **各パッケージのCLAUDE.md**: パッケージ固有の詳細情報

## 主な開発フロー

1. **要件確認**: 実装する機能の要件を明確化
2. **設計**: アーキテクチャに基づいた設計 ([docs/CODING_CONVENSIONS.md](docs/CODING_CONVENSIONS.md)参照)
3. **実装**: TDDまたは通常の開発手法で実装
4. **品質チェック**: `turbo check` によるコード品質確認
5. **テスト**: `turbo test` による自動テスト実行
6. **統合**: プルリクエストによるコードレビュー

