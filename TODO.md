# TODO
- [ ] `published/`以下のパッケージをgithub packagesに公開、利用手順を記述する
  - [ ] github actionsで自動化する
  - [ ] github packages権限を設定する(Organization全体にread onlyでいいと思う)

- [ ] published以下へのパッケージ追加手順や条件を整理
  - [ ] pythonパッケージもsubmodule使わずにいけるのでは...?
  - [ ] 既存のpublished以下のパッケージを条件に適合させる

- [ ] 既存のプロジェクトテンプレートから`published/shared-cdk`に移行する
  - [ ] ESM対応しながら移行(cjsだとesmで書いたcoreモジュール使えない事があって面倒くさい)
  - [ ] 使ってなさそうなものは削除, 移行するのはConstructsだけ, resources以下はサンプルとしてinfra以下か、サブディレクトリ切って配置
  - [ ] `xxxConstruct`のような命名をやめて`xxx`だけにする(名前が長いから)

- [ ] フロント関連
  - [ ] storybook/vitest統合でコンポーネントテストのサンプル・セットアップを追加
    - APIのモック実装のサンプルも入れたい
  - [ ] もうちょっと構造化する？ (`routes/-<page>`フォルダは少なくとも作ったほうがいい気もする)

- [ ] バックエンド関連
  - [ ] DynamoDBで実装したリポジトリのサンプル入れる

- [ ] AI関連
  - [ ] どこかにIAMロール作ってClaudeCodeAction使えるようにする

- [ ] その他アイディア
  - packages/以下は全部packages/sample/とかにして参照させてAIにコード生成させたほうが捗る？
  - 
