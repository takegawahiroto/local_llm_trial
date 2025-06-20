## 共通: 環境構築

shared-packageディレクトリにて、以下を実行してください

### 環境変数の設定
- `.env`ファイルを作成し、`.env_template`に従って環境変数を設定してください

### 開発環境のセットアップ

#### Option 1: VSCode + Devcontainer（※ 2025/03追記）
1. VSCodeに[Dev Containers拡張機能](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers)をインストール
2. VSCodeでプロジェクトフォルダを開く
3. コマンドパレット（Cmd/Ctrl + Shift + P）を開き、「Dev Containers: Reopen in Container」を選択
4. Devcontainerが自動的にビルドされ、開発環境が準備されます

#### Option 2: Dockerコマンドでの実行
- `docker build -t shared-package .` （Dockerfileをもとにコンテナのビルド）
- `docker run -it -v ${PWD}:/workspace shared-package /bin/bash` （Dockerコンテナに入る）

## 対話（※ 2025/03追記: エピソードトークの開示範囲が新規に追加されています）
### 対話の実行方法

デフォルト設定で実行する場合：
```shell
poetry run python scripts/run_dialogue.py
```

- ペルソナのヒアリングから、熟練者のエピソードトークまでを続けて検証可能です
- **注意**: 本番ではAI側から話しかける設定である都合上、最初のユーザー入力では何も入力せずに、Enterキーを押してください。

- 以下のコマンドライン引数を指定可能です。
    - `question_info_path`: 質問情報のパス。ただし本コードではsession_idxを一つ指定し、そのセッションの質問のみを実施するためご注意ください
    - `dialogue_history_path`: 対話履歴のパス。ここに対話履歴が保存され、途中から中断しても再開されます
    - `model_name`: モデル名（`gpt-4o` または `claude_35_sonnet` をご指定ください。完全版アプリでは前者を使用しています）
    - `knowhow_format`: ノウハウの生成形式（`topic_based` または `qa_based` をご指定ください。完全版アプリでは、csvダウンロード用に前者、対話中での表示に後者を使用しています）
    - `session_idx`: 質問リストの中で今回取り扱うセッションのインデックスを指定します (デフォルトは0)

コマンドライン引数を指定して実行する場合：
```shell
    poetry run python scripts/run_dialogue.py \
        --question_info_path "data/dialogue/my_questions.json" \
        --dialogue_history_path "data/dialogue/my_history.json" \
        --model_name "claude_35_sonnet" \
        --knowhow_format "qa_based" \
        --session_idx 1
```

検証方法
- 特定のステージのみ検証したいなどの場合は、`knowledge_transfer/dialogue/main.py`の`stages`から該当するステージをコメントアウトしてください。
- `knowledge_transfer/dialogue/shared_setting.py`に、キャラクター設定や、ノウハウフォーマットの設定、およびエピソードトークにおける開示範囲のプロンプトが記載されております。
    - ノウハウフォーマット(`*knowhow_format`)については、keyや構造を変えた場合、完全版アプリのPMLモジュール入力部分と不整合が発生する可能性があります。そのため完全版アプリにノウハウフォーマットの変更を反映する場合は、その旨もご連絡いただけると幸いです。
- `components`以下には、開示範囲の機能が検証できるコードが記載されております（弊社ノウハウを含むプロンプトテンプレートなどや、対話制御のコア実装を除いた簡易検証版です）
    - 上記コードの修正（promptなど）を、完全版アプリに反映する想定はないため、ご了承ください。

## 以下については、機能は2024/12時点での納品物と同様になります
### 質問リストの更新方法
デフォルト設定の場合：
```shell
poetry run python scripts/run_question_update.py
```

- 質問リストの更新コードを実行。更新したい質問リストのパス、対話履歴のパス、モデル名、セッションインデックスを指定可能です
- 以下のコマンドライン引数を指定可能です。
    - `question_info_path`: 質問情報のパス。ただし本コードではsession_idxを一つ指定し、そのセッションの質問のみを実施するためご注意ください
    - `updated_question_info_save_path`: 仮説更新後の質問情報の保存先のパス
    - `dialogue_history_path`: 対話履歴のパス。ここに対話履歴が保存され、途中から中断しても再開されます
    - `model_name`: モデル名（`gpt-4o` または `claude_35_sonnet` をご指定ください。完全版アプリでは前者を使用しています）
    - `session_idx`: 更新したい質問リストの属するセッションのインデックスを指定します（デフォルトは1で、`dialogue.main`をsession_idx=0で実行した場合を想定しています）
- 注意: 付属している`./data/question_info/question_info_example.json`は、質問リストアップデート確認のために、session_idx=1の一部質問については関連性の高い質問を人為的に作成しています。

コマンドライン引数を指定して実行する場合の例：
```shell
poetry run python scripts/run_question_update.py \
    --question_info_path data/question_info/question_info_example.json \
    --updated_question_info_save_path data/question_info/updated_question_info_example.json \
    --dialogue_history_path data/dialogue/dialogue_history.json \
    --model_name gpt-4o \
    --session_idx 1
```

## ドキュメント処理側
### 実行方法
デフォルト設定の場合：
```shell
poetry run python scripts/run_document_processor.py
```

- ドキュメントのパス、ページ番号、出力先パスを指定可能で、質問生成までを一気通貫で実行可能です
- 以下のコマンドライン引数を指定可能です：
    - `model_name`: 使用するLLMの種類（`gpt-4o` または `claude_35_sonnet`）
    - インプットデータの入力：
        - `document_path`: PDF形式のドキュメントへのパス（デフォルト: `data/pdf/giya.pdf`）
        - `page_numbers`: 処理するページ番号のリスト（指定しない場合は全ページを処理）
        - `parsed_text_path`: （任意）PDFから抽出されたテキストのパス。デフォルトではNone（使用しない）。
    - 出力データの保存先：
        - `image_dir`: PDFから変換された各ページ画像の保存ディレクトリのパス（デフォルト: `data/images`）
        - `save_dir`: 最終コンテキストの保存ディレクトリのパス（デフォルト: `data/context`）

コマンドライン引数を指定して実行する場合の例：
ドキュメントごとにカスタマイズが必要なパラメータは、`model_name`と`document_path`、および`page_numbers`です。
```shell
poetry run python scripts/run_document_processor.py \
    --model_name gpt-4o \
    --document_path data/pdf/neji.pdf \
    --page_numbers 1 2 3
```

テキスト抽出された情報を用いる場合（typo低減など文字認識精度向上）：
- 下記のようにparsed_text_pathを指定してください。
```shell
poetry run python scripts/run_document_processor.py \
    --model_name gpt-4o \
    --document_path data/pdf/neji.pdf \
    --page_numbers 1 2 3 \
    --parsed_text_path data/parsed_text/neji.json
```

出力データの保存先を変える場合：
- デフォルトでは下記のように、`data/images`と`data/context`に保存されますが、変更も可能です。
```shell
poetry run python scripts/run_document_processor.py \
    --model_name gpt-4o \
    --document_path data/pdf/neji.pdf \
    --page_numbers 1 2 3 \
    --image_dir data/images \
    --save_dir data/context/
```

注意：
- 出力コンテキストは自動的にYAML形式で保存されます（ファイル名は入力PDFの名前に基づいて生成）

### 検証方法
- `document_processor/shared_prompts`に、ドキュメント処理についてカスタマイズ可能な部分に該当するプロンプトが記載されています。
    - その際、変数名は変えずに、必ず値の文字列のみを変更するようにしてください。
    - プロンプトの一部は非開示である旨、ご了承ください。
- `document_processor/prompts`、`document_processor/steps`、`document_processor/main.py`は開示範囲のプロンプトを単体検証するためのコードです。
    - 上記コードの修正を、完全版アプリに反映する想定はないため、ご了承ください。

### YAMLファイルからの質問情報生成（※ 2025/04/09追記）
ドキュメント処理によって生成されたYAMLファイルから質問情報（QuestionInfo）を作成するスクリプトです。

実行方法：
```shell
poetry run python scripts/generate_question_info_from_yaml.py \
    --topic "ドキュメントのトピック" \
    --document_name "ドキュメント名" \
    --yaml_path "data/context/example.yaml"
```

- 以下のコマンドライン引数を指定可能です：
    - `topic`: 質問のトピック（必須）
    - `document_name`: ドキュメントの名前（必須）
    - `yaml_path`: YAMLファイルのパス（必須）
    - `page_numbers`: 処理するページ番号のリスト（指定しない場合は全ページを処理）

出力：
- デフォルトでは入力YAMLファイルと同じパスに拡張子を`.json`に変えて保存されます
- 出力されたJSONファイルは対話機能（`run_dialogue.py`）の入力として使用できます

コマンドライン引数を指定して実行する場合の例：
```shell
poetry run python scripts/generate_question_info_from_yaml.py \
    --topic "ネジの基礎" \
    --document_name "neji" \
    --yaml_path "data/context/neji.yaml" \
    --page_numbers 1 2 3
```

注意：
- このスクリプトは`run_document_processor.py`の実行後に使用することを想定しています
- 生成された質問情報には、ペルソナ質問（対話相手の名前、部署、専門分野を聞く質問）が自動的に含まれます
- 対話機能で使用する前に、生成された質問情報のフォーマットや内容を確認することをお勧めします
