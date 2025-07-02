from typing import Literal
from logging import getLogger

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

from knowledge_transfer import (
    DialogueRunner,
)
from .adapters import (
    openai_adapter,
    create_session_data_service,
    load_document_upload_result,
)

logger = getLogger(__name__)


chat_router = APIRouter()


class ChatPrepareRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    init_session: bool
    document_output_path: str


class ChatPrepareResponse(BaseModel):
    is_chat_ready: bool


@chat_router.post("/{session_id}/prepare")
async def chat_prepare(session_id: str, req: ChatPrepareRequest) -> ChatPrepareResponse:
    """
    Endpoint to handle chat interactions with a document based on the session ID.
    """
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )

    dialogue_runner = DialogueRunner(llm_service_adapter=openai_adapter)

    if req.init_session is True:
        upload_result = load_document_upload_result(req.document_output_path)
        dialogue_runner.init_session(
            session_data_service=session_data_service,
            document_reader_result=upload_result.document_reader_result,
            dialogue_plan=upload_result.dialogue_plan,
        )

    return ChatPrepareResponse(
        is_chat_ready=dialogue_runner.is_chat_ready(session_data_service)
    )


class ChatDocumentRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    document_output_path: str
    image_base_path: str | None = None
    image_api_base_url: str | None = None


class ChatDocumentResponse(BaseModel):
    document_markdown: str


@chat_router.post("/{session_id}/get_document")
async def get_document_for_chat(
    session_id: str, req: ChatDocumentRequest
) -> ChatDocumentResponse:
    """
    Endpoint to retrieve a document for chat based on the document ID.
    """
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )
    dialogue_runner = DialogueRunner(llm_service_adapter=openai_adapter)
    result = load_document_upload_result(req.document_output_path)

    pages_to_display = dialogue_runner.get_page_numbers_to_display(session_data_service)
    page_numbers = result.get_page_numbers()

    markdown_list = []
    prev_page = None

    for page in sorted(pages_to_display):
        # ページが連続していない場合に省略表示を追加
        if prev_page is not None and page > prev_page + 1:
            # 省略ページのコンテンツを作成
            omitted_pages_content = []
            for omitted_page in range(prev_page + 1, page):
                if omitted_page in page_numbers:
                    page_content = result.get_page_content(page_number=omitted_page)
                    omitted_pages_content.append(
                        f"### p.{omitted_page}\n\n{page_content}\n\n---\n"
                    )

            # 省略ページが1ページだけの場合は、範囲表示せずにそのページ番号だけを表示
            if prev_page + 1 == page - 1:
                summary_text = f"省略: p.{prev_page + 1}"
            else:
                summary_text = f"省略: p.{prev_page + 1}-{page - 1}"

            markdown_list.append(
                f"<details>\n"
                f"<summary>{summary_text}</summary>\n\n"
                f"{''.join(omitted_pages_content)}\n"
                f"</details>\n\n---\n"
            )

        if page in page_numbers:
            page_content = result.get_page_content(page_number=page)
            page_image_full = result.get_page_image_path(page_number=page)

            if not page_image_full:
                page_image_full = ""

            if req.image_base_path and req.image_api_base_url:
                if req.image_base_path in page_image_full:
                    relative_image_path = page_image_full.replace(
                        req.image_base_path, "", 1
                    )
                    image_src = req.image_api_base_url + relative_image_path
                else:
                    image_src = page_image_full
            else:
                # 従来の方式
                marker = "parse_document/images/"
                if marker in page_image_full:
                    relative_image_path = page_image_full.split(marker, 1)[1]
                    image_src = relative_image_path
                else:
                    image_src = page_image_full

            page_markdown = (
                f"## p.{page}\n"
                f'<img src="{image_src}" alt="図" width="600px">\n\n'
                f"{page_content}\n\n"
                "---\n"
            )
            markdown_list.append(page_markdown)
            prev_page = page

    markdown = "\n".join(markdown_list)
    return ChatDocumentResponse(
        document_markdown=markdown,
    )


class ChatWithDocumentRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    user_message: str
    is_reloaded: bool


class ChatWithDocumentMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    display_text: str = ""
    chat_finished: bool = False


class ChatWithDocumentResponse(BaseModel):
    messages: list[ChatWithDocumentMessage]


@chat_router.post("/{session_id}/completion")
async def chat_with_document(
    session_id: str, req: ChatWithDocumentRequest, background_tasks: BackgroundTasks
) -> ChatWithDocumentResponse:
    """
    Endpoint to handle chat interactions with a document based on the session ID.
    """
    dialogue_runner = DialogueRunner(
        llm_service_adapter=openai_adapter,
    )
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )

    result = dialogue_runner.chat_completion(
        user_message=req.user_message,
        is_reloaded=req.is_reloaded,
        session_data_service=session_data_service,
    )
    background_tasks.add_task(
        dialogue_runner.run_background_tasks,
        session_data_service=session_data_service,
    )

    return ChatWithDocumentResponse(
        messages=[
            ChatWithDocumentMessage(
                role="user",
                content=req.user_message,
            ),
            ChatWithDocumentMessage(
                role="assistant",
                content=result.response or "",
                display_text=result.display_text or "",
                chat_finished=result.is_finished,
            ),
        ]
    )


class ChatExportSummaryRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str


class ChatExportSummary(BaseModel):
    summary: str


@chat_router.post("/{session_id}/summary")
async def export_sumarry(
    session_id: str, req: ChatExportSummaryRequest
) -> ChatExportSummary:
    """
    Endpoint to handle chat interactions with a document based on the session ID.
    """
    dialogue_runner = DialogueRunner(
        llm_service_adapter=openai_adapter,
    )
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )
    summary = dialogue_runner.get_result_as_csv_string(session_data_service)
    return ChatExportSummary(
        summary=summary,
    )
