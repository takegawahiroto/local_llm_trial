from typing import Literal
from tempfile import NamedTemporaryFile

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

from knowledge_transfer import (
    DialogueRunner,
    DocumentUploadResult,
)
from .adapters import (
    openai_adapter,
    create_session_data_service,
)


chat_router = APIRouter()


class ChatPrepareRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    is_initial_session: bool
    document_json: str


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

    if req.is_initial_session is True:
        with NamedTemporaryFile() as temp_file:
            temp_file.write(req.document_json.encode())
            temp_file.flush()
            upload_result = DocumentUploadResult.from_json_file(temp_file.name)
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
    document_json: str


class ChatDocumentResponse(BaseModel):
    document_markdown: str


@chat_router.get("/{session_id}/document")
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
    with NamedTemporaryFile() as temp_file:
        temp_file.write(req.document_json.encode("utf-8"))
        temp_file.flush()
        result = DocumentUploadResult.from_json_file(temp_file.name)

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
            marker = "parse_document/images/"
            relative_image_path = page_image_full.split(marker, 1)[1]

            page_markdown = (
                f"## p.{page}\n"
                f'<img src="{relative_image_path}" alt="図" width="600px">\n\n'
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
