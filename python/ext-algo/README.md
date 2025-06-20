# トヨタノウハウ伝承案件

## Ph2 SWE向けインターフェース
### DocumentUploader（ドキュメントアップロード）

DocumentUploaderは、PDFドキュメントを読み込み、解析して対話計画を生成するためのクラスです。以下の処理を順番に実行します：

1. DocumentReaderによるPDF解析：PDFをページ単位で画像に変換し、LLMを使用してテキスト抽出
2. DialoguePlannerによる対話計画生成：抽出されたテキストから質問リストと対話計画を作成

具体実行例は [scripts/run_upload.py](scripts/run_upload.py) を参照ください。
また、中身のコードを追う場合は [knowledge_transfer/upload.py](knowledge_transfer/upload.py) を参照ください。

```python
import os

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer import (
    DocumentUploader,
    DocumentUploadResult,
    LLMServiceAdapter,
)

# 環境変数を読み込む
load_dotenv(override=True, verbose=True)

# Bedrockの初期化
client = AnthropicBedrock(
    aws_region=os.getenv("AWS_CLAUDE_REGION"),
    timeout=120.0,
)

# LLMプロバイダごとのインターフェースを吸収するサービス
llm_service = LLMServiceAdapter(client)

# DocumentUploaderの初期化
document_uploader = DocumentUploader(
    llm_service=llm_service,
    model_name=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
)

# PDFを読み込み、対話計画を生成する
result = document_uploader.run(
    pdf_path="path/to/your.pdf",
    image_save_dir="data/output/images"
)

# 結果をJSONファイルに保存
result.to_json_file("output.json")

# JSONからの読み込み
result = DocumentUploadResult.from_json_file("output.json")

# ページ番号とページ内容の取得（UI表示用）
page_numbers = result.get_page_numbers()
content = result.get_page_content(page_number=1)
image_path = result.get_page_image_path(page_number=1)

# 初回対話計画の取得
dialogue_plan = result.get_dialogue_plan()
```

#### DocumentUploader 設定可能なパラメータ

DocumentUploaderには以下の設定可能なパラメータがあります。これらは初期化時にカスタマイズすることができます：

```python
# カスタマイズされたパラメータでDocumentUploaderを初期化する例
document_uploader = DocumentUploader(
    llm_service=llm_service,
    model_name=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
    max_page_limit=30,                  # 会話の対象とする最大ページ数（増やすと処理時間も増えます）
    max_num_questions_per_session=5,    # セッションごとの質問数を増やす
    time_limit_minutes_per_session=20,  # セッション時間を延長
    batch_size=25,                      # バッチサイズを大きくする
    batch_submit_interval=0.5,          # バッチ送信間隔を短くする
    max_workers=30,                     # 並列処理のワーカー数を増やす
    raise_exception=True,               # ページごとの例外を発生させる（処理できないページがあると、途中で停止します）
)
```

| パラメータ | 説明 | デフォルト値 |
|------------|------|------------|
| `llm_service` | LLMサービスアダプタ（必須） | - |
| `model_name` | 使用するLLMモデル名（必須） | - |
| `max_page_limit` | 会話の対象とする最大ページ数（ノウハウ抽出は全てのページに対して行われます） | 20 |
| `max_num_questions_per_session` | セッションごとの最大質問数 | 3 |
| `time_limit_minutes_per_session` | セッションごとの制限時間（分） | 15 |
| `batch_size` | PDFテキスト抽出処理のバッチサイズ | 20 |
| `batch_submit_interval` | バッチ送信間隔（秒）- LLMへのリクエスト間隔 | 1.0 |
| `max_workers` | 並列処理の最大ワーカー数 | 20 |
| `raise_exception` | ページごとの例外を発生させるかどうか（デバッグ用） | False |

これらのパラメータを調整することで、大きなドキュメントの処理速度やパフォーマンス、生成される対話計画の品質をカスタマイズできます。例えば：

- 処理速度を上げたい場合は `batch_size` と `max_workers` を増やす（ただしAPI制限に注意）
- リクエスト頻度を調整するには `batch_submit_interval` を調整する

`run()` メソッドは `DocumentUploadResult` を返します。これには以下の情報が含まれます：

- `document_reader_result`: PDFの解析結果（ページごとのテキストと画像パス）
- `dialogue_plan`: 生成された初回の対話計画（セッション、ページ、質問のリスト）

### DialogueRunner（対話の実行）

DialogueRunnerは、DocumentUploaderで生成された対話計画を使用して、対話を実行するためのクラスです。以下の処理を順番に実行します：

1. セッションデータの読み込み：SessionDataServiceを使用してセッションデータを読み込みます。
2. 対話の進行：DialogueManagerを使用して対話を進行させます。

ローカルでの実行例は [scripts/run_dialogue_runner.py](scripts/run_dialogue_runner.py) を参照ください。
また、中身のコードを追う場合は [knowledge_transfer/dialogue_runner/main.py](knowledge_transfer/dialogue_runner/main.py) を参照ください。

#### DialogueRunner 設定可能なパラメータ

DialogueRunnerは以下のパラメータをカスタマイズすることができます：

```python
# DialogueRunnerの初期化例
dialogue_runner = DialogueRunner(
    dialogue_agent=custom_dialogue_agent,  # カスタム対話エージェント（オプション）
    llm_service_adapter=llm_service,       # カスタムLLMサービスアダプタ
    model_mapping={                        # モデルのマッピング設定
        LLMModel.GPT_4O: "gpt-4o",
        LLMModel.GPT_4O_MINI: "gpt-4o-mini",
    },
)
```

| パラメータ | 説明 | デフォルト値 |
|------------|------|------------|
| `dialogue_agent` | 対話エージェント実装 | デフォルトのDialogueAgent |
| `llm_service_adapter` | LLMサービスアダプタ | Azure OpenAI Client |
| `model_mapping` | LLMモデルのマッピング | 環境変数から設定 |

DialogueRunnerは内部で以下の処理を行います：

- デフォルト設定が指定されない場合は、環境変数から自動的に設定を読み込みます
- AzureOpenAIクライアントの設定には、以下の環境変数が使用されます：
  - `AZURE_OPENAI_API_VERSION`
  - `AZURE_OPENAI_ENDPOINT`
  - `AZURE_OPENAI_API_KEY`
- モデルマッピングには、以下の環境変数が使用されます：
  - `AZURE_OPENAI_MODEL_GPT4O`
  - `AZURE_OPENAI_MODEL_GPT4O_MINI`

主要なメソッドとその使い方：

- `init_session()`: 新しいセッションを初期化します（最初に一度だけ呼び出す）
- `chat_completion()`: ユーザーメッセージを受け取り、応答を生成します
- `run_background_tasks()`: バックグラウンドでノウハウ生成などのタスクを実行します
- `get_result_as_csv_string()`: 生成されたノウハウを CSV 形式で取得します

UIから呼び出す時のサンプルコード

```python
from typing import List
from concurrent.futures import ThreadPoolExecutor
from openai import AzureOpenAI
import logging

from knowledge_transfer import (
    LLMServiceAdapter,
    DocumentUploadResult,
    DialogueRunner,
    UIResult,
)

from ..domain.models import ChatMessage, DocumentDetail
from ..domain.repositories import SessionDataRepository
from ..domain.services import TextChatService

log = logging.getLogger(__name__)


class AlgoTextChatService(TextChatService):
    """実アルゴモジュールを使ったTextChatServiceの実装"""

    def __init__(
        self,
        session_data_repo: SessionDataRepository,
        azure_api_key: str,
        azure_api_version: str,
        azure_endpoint: str,
    ):
        self.session_data_repo = session_data_repo
        self.pool = ThreadPoolExecutor(max_workers=5)
        self.client = AzureOpenAI(
            api_key=azure_api_key,
            api_version=azure_api_version,
            azure_endpoint=azure_endpoint,
        )
        self.llm_service = LLMServiceAdapter(client=self.client)

    async def chat_completion(
        self,
        session_id: str,
        document: DocumentDetail,
        message: str,
        is_initial_message: bool,
    ) -> List[ChatMessage]:
        session_data_service = self.session_data_repo.get_algo_session_data_service(
            session_id=session_id,
        )
        dialogue_runner = DialogueRunner(llm_service_adapter=self.llm_service)
        upload_result = DocumentUploadResult.from_json_file(document.content_markdown)

        # セッションの初期化（初回のみ）
        if is_initial_message:
            dialogue_runner.init_session(
                session_data_service=session_data_service,
                document_reader_result=upload_result.document_reader_result,
                dialogue_plan=upload_result.dialogue_plan,
            )

        # チャットの準備ができているか確認
        is_ready = dialogue_runner.is_chat_ready(session_data_service)
        if not is_ready:
            log.warning(f"Chat is not ready for session_id: {session_id}")
            # エラーハンドリングを追加

        # 表示すべきページ番号を取得
        pages_to_display = dialogue_runner.get_page_numbers_to_display(session_data_service)

        # ユーザーとの対話を実行
        result: UIResult = dialogue_runner.chat_completion(
            user_message=message,
            session_data_service=session_data_service,
            is_reloaded=is_initial_message,
        )

        messages = [
            ChatMessage(
                role="user",
                content=message,
                display_content="",
                chat_finished=False,
            ),
            ChatMessage(
                role="assistant",
                content=result.response or "",
                display_content=result.display_text or "",
                chat_finished=result.is_finished or False,
            ),
        ]

        # バックグラウンドでノウハウ生成を実行
        self.pool.submit(
            dialogue_runner.run_background_tasks,
            session_data_service=session_data_service,
        )

        return messages

    async def export_knowhow(self, session_id: str, document: DocumentDetail) -> str:
        dialogue_runner = DialogueRunner(llm_service_adapter=self.llm_service)
        session_data_service = self.session_data_repo.get_algo_session_data_service(
            session_id=session_id
        )

        # DialogueRunnerには store_result メソッドはないため削除
        # 結果のCSV文字列を取得して返す
        return dialogue_runner.get_result_as_csv_string(session_data_service)
```

### GUIDialoguePlanner（対話計画生成）
GUIDialoguePlanner（gui_dialogue_planner.py）は、UIからの操作に応じて「対話計画（DialoguePlan）」を生成・更新し、セッションデータと連携するためのインターフェースを提供するクラス群です。
UIエンジニアがこのクラスを利用する際のポイントを以下にまとめます。

#### 目的

- **対話計画の初期化・更新**
  ユーザーがドキュメントをアップロードしたり、ページ選択などの操作を行った際に、最適な対話計画（質問リストや進行フロー）を生成・更新します。
- **セッションデータとの連携**
  生成した対話計画やドキュメント解析結果をセッションデータに保存・復元します。
- **チャット準備状態の管理**
  対話計画の生成中・完了など、UIでチャットを開始できる状態かどうかを判定できます。


#### 主なクラス・インターフェース

1. `GUIDialoguePlannerInterface`
- GUIから次回の対話計画を生成するためのインターフェース（抽象基底クラス）。
- 主なメソッド:
    - `init_session(session_data_service, document_reader_result, dialogue_plan)`
        - 新規セッション開始時に、ドキュメント解析結果と初期対話計画をセッションデータに保存。
    - `update_dialogue_plan(session_data_service, start_page=None)`
        - ページ選択などに応じて対話計画を再生成し、セッションデータを更新。
    - `is_chat_ready(session_data_service)`
        - チャットが開始可能な状態かどうかを返す（UIでローディング表示制御などに利用）。

2. `GUIDialoguePlannerImpl`
- 実際の実装クラス。`LLMServiceAdapter`やモデル名などを受け取り、LLMを使って対話計画を生成します。
- 内部で `LLMSequentialPlanner` を利用し、ページやセッションごとに最適な質問リストを作成します。
- セッションデータの保存・復元、ユーザー情報の反映も自動で行います。

#### UI統合時の利用イメージ

1. **新規セッション開始時**
    - ドキュメント解析結果（DocumentReaderResult）と初期対話計画（DialoguePlan）を用意し、`init_session()`を呼び出す。
2. **ページ選択や再計画時**
    - `update_dialogue_plan()`に開始ページ番号を渡して呼び出す。計画生成中はUIでローディング表示を行い、完了後にチャットを有効化。
3. **チャット開始可否の判定**
    - `is_chat_ready()`でチャット可能かどうかを判定し、UIの入力欄の有効/無効を切り替える。

#### 典型的な呼び出し例（擬似コード）

ポーリングの実際の様子は [scripts/run_update_dialogue_plan.py](/scripts/run_update_dialogue_plan.py) を参照してください。

```python
import os
from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer import (
    LLMServiceAdapter,
)
from knowledge_transfer.dialogue_planner.gui_dialogue_planner import (
    GUIDialoguePlannerImpl,
)
# 他、必要に応じて
# from knowledge_transfer.core.document import DocumentReaderResult
# from knowledge_transfer.core.dialogue_plan import DialoguePlan
# from knowledge_transfer.services.session import SessionDataService

# 1. 環境変数の読み込み
load_dotenv(override=True, verbose=True)

# 2. Bedrockクライアントの初期化
client = AnthropicBedrock(
    aws_region=os.getenv("AWS_CLAUDE_REGION"),
    timeout=120.0,
)

# 3. LLMServiceAdapterの初期化
llm_service = LLMServiceAdapter(client=client)

# 4. GUIDialoguePlannerの初期化
planner = GUIDialoguePlannerImpl(
    llm_service=llm_service,
    model_name=os.getenv("AWS_CLAUDE_MODEL_SONNET"),
)

# 5. 新規セッション開始（例）
# document_reader_result: DocumentReaderResult = ...
# dialogue_plan: DialoguePlan = ...
# session_data_service: SessionDataService = ...
# こちらのメソッドは毎回呼び出しても構わない（すでにsetされていたら上書きせず処理を終了する）
planner.init_session(
    session_data_service=session_data_service,
    document_reader_result=document_reader_result,
    dialogue_plan=dialogue_plan,
)

# 6. ページ選択や再計画
planner.update_dialogue_plan(
    session_data_service=session_data_service,
    start_page=5,  # 例: 5ページ目から再計画。こちらはユーザーの指定あり
)

# 7. チャット準備状態の確認（定期的にポーリング）
if planner.is_chat_ready(session_data_service):
    # チャット入力欄を有効化
    ...
else:
    # ローディング表示
    ...
```

#### 注意点
- 対話計画の生成中（`update_dialogue_plan`実行中）は、`is_chat_ready`がFalseになるため、UIでローディング表示を推奨します。
- 例外発生時はログ出力され、基本的には前回の計画が維持されます。

### LLMServiceAdapter（LLMサービスアダプタ）

LLMServiceAdapterは、異なるLLMプロバイダー（OpenAI、Anthropicなど）のインターフェースを統一するためのアダプタークラスです。このクラスを使用することで、プロバイダーやモデルの違いを意識せずにLLMを利用できます。

LLMServiceAdapterの使用例

```python
import os
from anthropic import AnthropicBedrock
from openai import AzureOpenAI

from knowledge_transfer import LLMServiceAdapter

# OpenAI (Azure) を使用する場合
openai_client = AzureOpenAI(
    api_version="2023-05-15",
    azure_endpoint="https://your-endpoint.openai.azure.com/",
    api_key="your-api-key",
)
openai_service = LLMServiceAdapter(client=openai_client)

# Anthropic (Bedrock) を使用する場合
anthropic_client = AnthropicBedrock(
    aws_region="us-east-1",
    timeout=120.0,
)
anthropic_service = LLMServiceAdapter(
    client=anthropic_client,
    max_tokens=4000,
    max_retries=5,
    enable_thinking=True
)
```

#### LLMServiceAdapter 設定可能なパラメータ

LLMServiceAdapterには以下の設定可能なパラメータがあります：
※ 2025/03/27: thinkingを使用する場合、anthropicのverをあげる必要あり。そのためにはtool-llmsの依存を剥がす必要ある

| パラメータ | 説明 | デフォルト値 |
|------------|------|------------|
| `client` | LLMクライアントインスタンス（AzureOpenAI、AnthropicBedrockなど） | （必須） |
| `max_tokens` | 応答生成に使用する最大トークン数 | 8000 |
| `max_retries` | エラー発生時の最大リトライ回数 | 3 |
| `retry_min_wait` | リトライ間の最小待機時間（秒） | 2 |
| `retry_max_wait` | リトライ間の最大待機時間（秒） | 60 |
| `retry_multiplier` | 指数バックオフのための乗数 | 1.5 |
| `enable_thinking` | 思考プロセスを有効にするかどうか（Anthropicのみ） | False |
| `budget_tokens` | バジェットトークン数（Anthropicのみ） | 10000 |

これらのパラメータを調整することで、LLMリクエストの動作をカスタマイズできます。たとえば：

- `max_tokens`を増やすと、より長い応答を生成できます（モデルの制限内, anthropic限定。sonnet 3.7の場合は20000まで確保しておきたい）
- `max_retries`と関連パラメータを調整することで、API障害時の回復力を高められます（現状、openaiはAzureOpenAIインスタンスの初期化時に設定するのでanthropicのみ）
- Anthropicモデルを使用する場合は、`enable_thinking`を有効にすることで思考プロセスを活用できます

#### リクエストメソッド

LLMServiceAdapterは、以下の主要なリクエストメソッドを提供します：

- `request(param)`: テキスト応答を返す基本的なリクエスト
- `request_json(param)`: JSON形式の応答を返すリクエスト
- `request_parallel(params, ...)`: 複数のリクエストを並列実行
- `request_json_parallel(params, ...)`: 複数のJSONリクエストを並列実行

並列実行メソッドには、さらに以下のオプションがあります：

- `batch_size`: 一度に処理するリクエストの数
- `batch_submit_interval`: バッチ間の待機時間（秒）
- `max_workers`: 並列実行に使用する最大ワーカー数
- `raise_exception`: エラー発生時に例外を発生させるかどうか

# 2025/3/19 設計に関する備忘メモ
- 対話部分はステートマシンを使って実装されている
- 本来的な設計として
    - トランジション判定はできれば局所化せず、一元管理したいが、できていない（各所に散らばっており、ステート更新がしづらい設計）
- ステートをどの単位で分けるか？の基準について
    - 基本、各ステートは「状態判定と更新 (process input)」と「生成 (generate response)」のサイクルで回っている
    - ただ、状態判定の際に設定した変数の値によって、生成の挙動を分けたい場合が出てくる
    - 本来、生成の挙動が分かれる = ステートも別個、という単位になるはずであるが、現実問題、さまざまな粒度があり、例えばプロンプトの中で処理を分岐する際は同じステート内でif-then定義するなど、基準がバラバラになっている
    - そこで同じステートに括る基準の一つとして下記を暫定定義しておく：「状態判定と更新」時の変数を引き継ぐ必要があるのであれば、基本は同じステートに属する
    - ステートを跨いで、状態判定時に設定した変数を参照することは基本的にない（名前など、グローバルな変数はセッションデータに格納する）
- こうした名前空間のルールやライフサイクルなど、諸々の設計はどこかのタイミングでまとまった時間をとってリファクタすることが望まれるが、現時点では手が加えられていない状態。

## 動作方法
### 対話
- データ準備
    - 対話アルゴの動作には、以下の用意が必要です。
        - QuestionInfo: 熟練者に聞く事前生成されたノウハウと質問リスト
    - データの準備方法は以下の通りです。
        - QuestionInfo: [Driveからダウンロード](https://drive.google.com/drive/u/0/folders/1tuMROH2JH3B3FkCiMkg-wYESLFQpRJDP)してください。
- 対話の実行
    - 対話の動作検証用にstreamlitを用意しています。（推奨）
        - streamlitを使った対話の実行
            - streamlitを使って対話を実行するには、以下のコマンドを実行してください。
                ```bash
                streamlit run scripts/run_streamlit.py
                ```
            - スクリプトの最初で以下のパスをカスタマイズできます:
                - QUESTION_JSON: 質問情報JSONファイルのパス
                - MARKDOWN_FILE: ノウハウ文書のMarkdownファイルのパス
            - 上記ファイルが手元にない場合は、例えばDriveに保管の「デプロイ用」フォルダ https://drive.google.com/drive/u/0/folders/10E1PSk5iNAgax7wycCI76PnAcRV23e0U をzipダウンロードしてください（すなわちimagesの相対パスを保ちながら）
            - 実行すると、ブラウザが開き、対話用のUIが表示されます（vscode上で実行すると、Your application running on port 8501 is available. Open in Browserみたいなオプションが自動でててくるので便利です）。ターミナル上なら、適当にssh port forwardしてlocalhostから開いてください。
            - UIには以下の要素が含まれています:
                - 左側: ノウハウ文書の表示
                - 右側: チャット画面
                - サイドバー: 現在のステータス(文書インデックス、質問インデックス等)の表示
            - チャット入力欄にメッセージを入力することで対話を進めることができます。
            - 対話の結果は自動的にJSONファイルとCSVファイルに保存されます。
    - 対話をCLIで実行するには、以下のコマンドを実行してください。
        ```bash
        python3 scripts/run_dialogue.py
        ```
        - input形式で、ユーザー: というプロンプトがでます。
        - 初めはAIから話しかけるので、何も言わずにEnterを押してください。
        - その後は対話を続けてください。

- データ保存
    - 対話を動作させると、SessionDataが指定のパスにリアルタイムで書き込まれます。
    - 実環境ではS3とやりとりして同期しますが、ローカルで動作させる際には `LocalSessionDataService` を使用しています。

## アルゴ概要
### 対話
```mermaid
stateDiagram-v2
    direction LR
    [*] --> 1: 開始
    1 : 1. NAME_REQUEST\n名前を伺う
    2 : 2. QUESTION\n質問フェーズ
    3 : 3. SUPPLEMENTARY CONFIRMATION\n補足確認フェーズ
    4 : 4. KNOWHOW_GENERATION\nノウハウ生成フェーズ
    5 : 5. SESSION_END\n全てのノウハウを出力
    6 : 6. FREECHAT\n雑談

    1 --> 1 : 名前がわからない
    1 --> 2 : 名前がわかれば
    2 --> 2 : 回答がゴールに対して不十分\n(追加質問生成)
    2 --> 3 : 回答がゴールに対して十分
    3 --> 2 : 補足が不十分\n(追加質問生成)
    3 --> 4 : 補足が十分
    4 --> 2 : まだ質問リストがある
    4 --> 5 : 質問リストを全て消化
    5 --> 6 : 終了
    6 --> 6 : 雑談を継続
```

### SWE向けインターフェース
以下のスクリプトを参照ください。

[scripts/run_dialogue.py](scripts/run_dialogue.py)

```python
from knowledge_transfer.dialogue.dialogue_v2 import DialogueManager
from knowledge_transfer.dialogue.question import QuestionInfo
from knowledge_transfer.services.session import LocalSessionDataService


question_info = QuestionInfo.from_json(file_path=question_info_path)
session_data_service = LocalSessionDataService(file_path=session_data_path)
dialogue_manager = DialogueManager()

is_reloaded = args.first_reload
try:
    while True:
        user_message = input("\033[91mユーザー: \033[0m")
        try:
            result = dialogue_manager.chat(
                user_message=user_message,
                question_info=question_info,
                session_data_service=session_data_service,
                is_reloaded=is_reloaded,
            )
            is_reloaded = False
            result.show()
            if result.is_finished:
                dialogue_manager.store_result(
                    question_info=question_info,
                    session_data_service=session_data_service
                )
                csv_str = dialogue_manager.get_result_as_csv_str()
                if knowhow_csv_save_path:
                    dialogue_manager.result_to_csv(file_path=knowhow_csv_save_path)
                break

            # バックグラウンドで実行したいノウハウ生成タスク
            dialogue_manager.knowhow_generation_background_task(
                question_info=question_info,
                session_data_service=session_data_service,
            )
        except Exception:
            logger.error(f"Error: {traceback.format_exc()}")
            break
```

### 実装

### アルゴリズムの概要
DialogueManagerクラスは、対話システムの中核を担う重要なコンポーネントです。以下に、その主要な機能と動作の流れを説明します：

1. **初期化**:
   - 各ステージ（NAME_REQUEST, QUESTION, SUPPLEMENTARY_CONFIRMATION, KNOWHOW_GENERATION, SESSION_END, FREECHAT）に対応するハンドラーを初期化します。

2. **対話の進行 (chat メソッド)**:
   - セッションデータから現在の状態（Status）を読み込みます。
   - ユーザーのメッセージを受け取り、現在の状態に追加します。
   - 現在のステージに対応するハンドラーを使用して、状態を更新します。
   - 更新された状態に基づいて、システムの応答を生成します。
   - 生成された応答を状態に追加し、セッションデータを保存します。

3. **ステージ管理**:
   - 各ステージ（名前の確認、質問、補足確認、ノウハウ生成、セッション終了、フリーチャット）に対して専用のハンドラーが用意されています。
   - 現在のステージに応じて適切なハンドラーを選択し、対話を進行させます。

4. **状態の保存と読み込み**:
   - SessionDataServiceを使用して、対話の状態をセッション間で永続化します。
   - 対話の再開時に前回の状態を復元できるようにしています。

このアルゴリズムにより、ユーザーとシステム間で自然な対話の流れを維持しながら、必要な情報を収集し、適切なタイミングでノウハウを生成することが可能になります。各ステージは明確に分離されており、必要に応じて容易に拡張や修正を行うことができる設計になっています。

### AE開発むけ
コミット時は下記を実行し、フォーマッターを適用してください。
```bash
make format
```
