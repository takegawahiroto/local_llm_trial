# ディレクトリ概要

フロントエンドの実装コードを管理。各ファイル・ディレクトリの役割は以下の通り。

## 構成

- **components /**  
  再利用可能な UI コンポーネント群。ボタンやフォームなどを提供。

- **pages /**  
  ルーティング単位の画面コンポーネント群。

- **utils /**  
  汎用的なユーティリティ関数群。

- **api-client.ts**  
  OpenAPIスキーマを型に利用したAPIクライアント定義。

- **api-schema.ts**  
  `openapi-typescript`によって自動生成されたAPIスキーマ定義。

- **App.tsx**  
  ルートコンポーネント。全体のレイアウトとルーティングを管理。

- **atoms.ts**  
  グローバルステート定義。`jotai`を用いた状態管理とルーティングを提供。

- **main.tsx**  
  エントリポイント。`ReactDOM.createRoot` でアプリを初期化。

- **release-notes.md**  
  リリースノート。変更履歴を記録し、ここに記載した内容がリリース一覧ダイアログに表示される。

- **tailwind.css**  
  TailwindCSSのベースレイヤー定義。

- **types.ts**  
  OpenAPIスキーマに基づく型エイリアスを定義。共通で利用する型を提供。

- **vite-env.d.ts**  
  Vite 用型定義ファイル。`import.meta.env` の型情報を補完。
