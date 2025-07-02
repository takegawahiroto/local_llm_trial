# 開発ガイド

このプロジェクトの開発手順と基本的な環境設定について説明します。詳細な実装方法は`docs/development/`以下のドキュメントを参照してください。

## 開発環境セットアップ

### 主要な利用ツール
1. **mise**: ランタイム管理（Node.js, Python, pnpm, uvを自動インストール）
2. **Turborepo**: プロジェクト全体のビルド・タスクランナー(ワークスペース管理・パッケージマネージャーはpnpmを使用)

### セットアップ手順
```bash
curl https://mise.run | sh # miseのインストール（まだの場合）
mise install
pnpm install
```

### 開発コマンド
pnpmをスクリプト実行に利用せず、依存関係が適切に実行されるturboコマンドを使用すること
```bash
turbo dev         # 開発サーバー起動
turbo build       # typescriptビルドやコード生成
turbo test        # テスト実行
turbo check       # lint・format・型チェック

# 特定パッケージのみ実行する場合, --filter <package-name> を使用
turbo build --filter @repo/core
```

### ディレクトリ構造
```
docs/                         # ドキュメント
├── DEVELOPMENT_GUIDE.md      # 開発ガイド
├── ARCHITECTURE.md           # このファイル
├── CODING_CONVENSIONS.md     # テスト・エラー・DI・コーディング規約
├── DOMAIN_MODELING_GUIDE.md  # ドメインモデリングガイド
└── domain-modeling/          # ドメインモデリング結果

apps/                         # Node.js アプリケーションパッケージ
└── api/                      # (例)Web APIアプリケーション

packages/                     # Node.js ライブラリパッケージ
├── python-xxx/               # (例) Python で実装されたモジュールを使うためのinfra実装やラッパー
│   ├── package.json/         #   package.jsonも配置して依存関係はturborepo/pnpm workspaceで管理
│   └── python/               #   pythonパッケージを配置
├── shared/                   # 共通ライブラリ
└── core/                     # コアビジネスロジック実装

scripts/                      # 開発支援スクリプト
├── fastapi-to-ts.py          # Python API → TypeScript型定義生成
└── ...                       # その他開発ツール

mise.toml                     # 開発環境設定
turbo.json                    # Turborepo設定
package.json                  # ルートパッケージ設定
pnpm-workspace.yaml           # pnpmワークスペース設定
```

- pythonパッケージも含めて必要なものはpnpm workspace/turboporeでの管理対象とし必要なものにはpackage.jsonを配置する。利用例は以下の通り
  - python apiの型定義を生成してそれをNode.js側で利用する場合
  - turboコマンドでcheckやtestをまとめて実行したい場合

## 開発フロー

新規機能・追加開発を行う場合には以下の手順で進めること

1. **仕様確認**: 開発対象の機能について`docs/domain-modeling/`以下の関連ドキュメントを確認する
   - 仕様が定義されていない場合、`docs/DOMAIN_MODELING_GUIDE.md`を参照し、モデリングセッションの実施・仕様修正の提案を行う

2. **テスト作成**: 新規機能開発・変更の場合、[テスト規約](./development/STANDARDS.md#テスト規約)に従い、主要なテストケースを実装に先立って作成する

3. **実装**: [コーディング規約](./development/STANDARDS.md#コーディング規約)に従ってコードを実装する
   - Node.js側（packages/）の実装
   - 必要に応じてPython側（python/）の実装
   - API連携部分の型定義生成・更新

4. **テスト追加/修正**: 実装内容に基づき追加テストが必要な場合はテストを追加・修正する

5. **テスト実行**: テスト/lint/formatを実行し、すべてが通過するまで修正を行う

## 関連ドキュメント
関連する作業を行うときには以下のドキュメントを参照すること

- [アーキテクチャ・実装詳細](./ARCHITECTURE.md)
- [コーディング規約](./CODING_CONVENSIONS.md)
- [依存注入](./DEPENDENCY_INJECTION.md)
- [ドメインモデリングガイド](./DOMAIN_MODELING_GUIDE.md)

