"""
o1で分析
"""

import os

from knowledge_transfer.document_reader.providers.document_parser import (
    DocumentParsedResult,
)
from knowledge_transfer.services.llm_v2 import (
    LLMMessage,
    LLMRequestParam,
    LLMServiceAdapter,
)


def analyze_document(
    document_parsed_result: DocumentParsedResult,
    llm_service: LLMServiceAdapter,
    model_name: str,
) -> None:
    context = document_parsed_result.format_pages()

    system_message = """
全体フローの概要
私たちのシステムは以下のステップで知識を獲得・整理します。

(1) ドキュメント読み込み（DocumentReader）：熟練者から与えられたPDF・議事録・手順書などを読み込み、要点・ノウハウを抽出（ただし議事録等には明確なノウハウがない場合もある）。
(2) 対話プラン作成（DialoguePlanner）：ドキュメントの内容や過去ログをもとに、熟練者に「何を」「どの順序で」聞くか決定。
(3) 対話実行（DialogueExecutor）：計画にもとづき、熟練者と対話して新たな知見を得る。
(4) ノウハウ管理（KnowhowManager）：ドキュメント由来＋対話由来の知識を統合し、最終的な推奨アクションや条件を構造化。

上記ワークフローのステップのうち、「(1) ドキュメント読み込み」と「(2) 対話プラン作成」を実行してほしい。
具体的には、以下のような作業をお願いします。

1. ドキュメントの要約やノウハウ抽出
- ドキュメント要約
    - どんな話題が書かれているか、簡潔に要約してください。

- 既にわかるノウハウ／結論／示唆
    - 明確に書かれている作業手順や注意事項があれば抜き出す。
    - 議事録なら、決定事項や合意事項などを列挙。
    - 以下の形式で記載してください：
    ```
    【ノウハウ】記載内容
    【参照】p.X
    【補足】必要に応じて補足説明（任意）
    ```

- 不足情報（あいまい／書かれていないが必要そうな点）
    - ドキュメントだけでは分からない点、矛盾している箇所、不足している背景などをリストアップ。
    - なぜ不足しているのか・どういう観点が抜けているのかをできる範囲で説明。
    - 以下の形式で記載してください：
    ```
    【不足点】具体的な不足情報の内容
    【参照】p.X（この話題に関連する記述がある箇所）
    【理由】なぜ不足していると判断したか、どういう観点が抜けているか
    ```

2. 対話の戦略プラン作成

15分程度で完結する対話プランを作成してください。

   - **目的**: ドキュメントだけでは不十分な情報や、熟練者が持つ tacit knowledge をできるだけ効率的に引き出す。
   - **考慮してほしい視点**:
     - 対話のゴール設定（何がわかれば「成功」と言えるか）
     - 対話の流れ・構成（どのテーマを先に、どのテーマをあとに話すか など）
     - 対話中に意識するトーンやアプローチ（雑談形式で切り出す、論理的なフレームワークで質問する、など）
     - 途中で発生し得るリスクや懸念（センシティブな話題に触れる場合の注意点 など）
     - 不測の展開（回答が得られなかった場合の対処、予定外のテーマへの発展 など）

3. 上記の戦略に沿って、もし必要があればテーマごとに「どんな情報を深堀りしたいか」や「どんな段取りで話すか」を記載してください。
   - 具体的な質問例があっても構いませんが、「質問リスト」ではなく「対話をどう展開するかの全体方針（意図や順序）」を重視してください。

【出力形式】
- Markdown形式で、以下のようなセクションを設けてください:

  1. **ドキュメント概要 / 抽出内容**（ドキュメントに書かれている情報の整理）
  2. **対話戦略プラン**
     - 目的とゴール
     - 対話の流れ（段階的プラン）
     - 対話のトーンや深掘りアプローチ
     - リスク・懸念への対処
     - 不測の展開への備え
  3. （任意）**具体的に検討したいテーマや項目**があれば箇条書きで挙げる
"""

    user_message_template = """
下記が、熟練者から提供されたドキュメントを、ページごとにHTML形式にパースしたものです。

文書の内容：
{context}

それでは分析をお願いします。
"""

    print("context", context)
    param = LLMRequestParam(
        system=system_message,
        messages=[
            LLMMessage(
                role="user",
                content=user_message_template.format(context=context),
            ),
        ],
        model=model_name,
    )
    response = llm_service.request(param)
    return response


if __name__ == "__main__":
    import json
    from pathlib import Path

    from dotenv import load_dotenv
    from openai import AzureOpenAI

    load_dotenv()

    json_path = "/home/ec2-user/toyota-knowledge-transfer-algo/data/20250204/01.json"
    parsed_result = DocumentParsedResult.from_json_file(json_path)

    analyzed_json_path = (
        Path(json_path).parent / f"{Path(json_path).stem}_analyzed.json"
    )

    client = AzureOpenAI(
        api_key=os.getenv("AZURE_OPENAI_API_KEY_O1"),
        api_version=os.getenv("AZURE_OPENAI_API_VERSION_O1"),
        azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT_O1"),
    )
    llm_service = LLMServiceAdapter(client)

    analyzed_result = analyze_document(
        parsed_result, llm_service, os.getenv("AZURE_OPENAI_MODEL_O1")
    )
    print("analyzed_result", analyzed_result)
    result = {
        "analyzed_result": analyzed_result,
        "parsed_result": parsed_result.model_dump(exclude_none=True),
    }
    with open(analyzed_json_path, "w") as f:
        json.dump(result, f, ensure_ascii=False, indent=4)

    # with open(analyzed_json_path, "r") as f:
    #     result = json.load(f)
    # print("analyzed_result", result["analyzed_result"])
