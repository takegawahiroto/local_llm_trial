import os

from anthropic import AnthropicBedrock
from dotenv import load_dotenv

from knowledge_transfer import (
    CacheDecorator,
    DocumentUploader,
    DocumentUploadResult,
    LLMServiceAdapter,
)

if __name__ == "__main__":
    # 環境変数を読み込む
    load_dotenv(override=True, verbose=True)

    # Claude クライアントを初期化
    client = AnthropicBedrock(
        aws_region=os.getenv("AWS_CLAUDE_REGION"),
        timeout=120.0,
    )
    llm_service = LLMServiceAdapter(client)

    # ローカルキャッシュを有効化
    llm_service = CacheDecorator(llm_service, cache_dir="cache/llm_cache", verbose=True)

    # DocumentUploaderを初期化
    model_name = os.getenv("AWS_CLAUDE_MODEL_SONNET")
    print(f"model_name: {model_name}")
    document_uploader = DocumentUploader(
        llm_service=llm_service,
        model_name=model_name,
    )

    # PDFを読み込み、対話計画を生成する
    pdf_path = "data/サンプルドキュメント/工作図の読み方_01-20.pdf"
    result = document_uploader.run(
        pdf_path=pdf_path, image_save_dir="data/output/images"
    )

    # 結果をJSONファイルに保存
    result.to_json_file("data/output/document_upload_result.json")

    # 保存した結果を読み込む
    result = DocumentUploadResult.from_json_file(
        "data/output/document_upload_result.json"
    )

    # ドキュメントリーダーの結果を表示
    print("Document Reader Result:")
    for page_number in result.document_reader_result.get_page_numbers():
        print(f"Page {page_number}:")
        print(result.document_reader_result.get_page_content(page_number))
        image_path = result.document_reader_result.get_page_image_path(page_number)
        if image_path:
            print(f"Image path: {image_path}")
        print("\n")

    # 対話計画を表示
    print("Dialogue Plan:")
    print(f"トピック: {result.dialogue_plan.topic}")
    print(f"資料名: {result.dialogue_plan.document_name}")

    # セッション情報を表示
    print("\nセッション情報:")
    sessions = result.dialogue_plan.get_sessions()
    for session_idx in sessions:
        print(f"\nセッション {session_idx}:")

        # セッションのページリストを表示
        pages = result.dialogue_plan.get_page_list(session_idx)
        print(f"  ページリスト: {', '.join(pages)}")

        # 各ページの質問を表示
        for page in pages:
            print(f"\n  ページ {page} の質問:")
            questions = result.dialogue_plan.get_questions_by_page(session_idx, page)
            for i, q in enumerate(questions):
                print(
                    f"    {i+1}. {q.content}"
                )  # DocumentBasedQuestion の質問内容は content フィールド

    # ペルソナ質問を表示
    if result.dialogue_plan.persona_questions:
        print("\nペルソナ質問:")
        for i, q in enumerate(result.dialogue_plan.persona_questions):
            print(f"  {i+1}. {q.question} (セッション {q.session_idx}, キー: {q.key})")

    # 知識項目の一部を表示
    print("\n知識項目サンプル (最初の5件):")
    for i, item in enumerate(result.dialogue_plan.knowhow_items[:5]):
        print(f"  {i+1}. アクション: {item.action}")  # KnowhowItem はPydanticモデル
        print(f"     内容: {item.get_as_str()}")  # get_as_str() メソッドを使用
        print(f"     ページ: {item.page}")  # page_nameではなくpage
