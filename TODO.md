# TODO
- [ ] `publushed/`以下を別リポジトリに移動したうえで、ライブラリ公開リポジトリにする
  - [ ] github packagesに公開する仕組みを整える, changesetsなどを使う
  - [ ] github packages権限を設定(必要そうなら)
  - [ ] パッケージ追加手順や条件を整理してドキュメンテーション

- [ ] pythonのsubmodule使わないパッケージ共有をなにか考える

- [ ] 既存のプロジェクトテンプレートのインフラコードを`published/shared-cdk`に移行する
  - [ ] ESM対応しながら移行(cjsだとesmで書いたcoreモジュール使えない事があって面倒くさい)
  - [ ] 使ってなさそうなものは削除, 移行するのはConstructsだけ, resources以下はサンプルとしてpackages/cdk以下へ移動。this使ってなかったりするのでこの際直したい
  - [ ] 命名なども必要に応じて見直し

- [ ] フロントのサンプル関連
  - [ ] storybook/vitest統合でコンポーネントテストのサンプル・セットアップを追加
    - APIのモック実装のサンプルも入れたい
  - [ ] もうちょっと構造化する？ (`routes/-<page>`フォルダは少なくとも作ったほうがいい気もする)

- [ ] バックエンドのサンプル関連
  - [ ] DynamoDBで実装したリポジトリのサンプル入れる

- [ ] AI関連
  - [ ] どこかにのアカウントにIAMロール作ってClaudeCodeAction使えるようにする
  - [ ] ClaudeCodeのAgent/Commandを共有したり育てる仕組み, ccがデファクトになるのか

- [ ] その他アイディア
  - packages/以下は全部packages/sample/とかにして参照させてAIにコード生成させたほうが捗る？
  - 
