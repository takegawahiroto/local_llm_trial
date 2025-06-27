from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

from knowledge_transfer import (
    DocumentUploadResult,
)

from .adapters import create_session_data_service, dialogue_planner


select_page_router = APIRouter()


class DocumentSelectablePagesRequest(BaseModel):
    document_output_path: str


class DocumentContentPage(BaseModel):
    page_number: int
    image_path: str
    content_markdown: str


class DocumentSelectablePagesResponse(BaseModel):
    pages: list[DocumentContentPage]


thread_pool = ThreadPoolExecutor(max_workers=4)


@select_page_router.get("/{session_id}")
async def get_selectable_pages(
    session_id: str,
    req: DocumentSelectablePagesRequest,
) -> DocumentSelectablePagesResponse:
    """
    Endpoint to retrieve selectable pages for a document by its ID.
    """
    result = DocumentUploadResult.from_json_file(req.document_output_path)
    page_numbers = result.get_page_numbers()

    page_contents = []
    for page in sorted(page_numbers):
        page_content = result.get_page_content(page_number=page)
        image_full_path = result.get_page_image_path(page_number=page)
        marker = "parse_document/images/"
        relative_image_path = image_full_path.split(marker, 1)[1]

        page_contents.append(
            DocumentContentPage(
                page_number=page,
                image_path=relative_image_path,
                content_markdown=page_content,
            )
        )

    return DocumentSelectablePagesResponse(pages=page_contents)


class SelectPageForChatRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str
    chat_session_id: str
    document_output_path: str
    start_page: int


@select_page_router.post("/{session_id}")
async def select_page_for_chat(
    session_id: str, req: SelectPageForChatRequest, background_tasks: BackgroundTasks
):
    """
    Endpoint to select a page for chat based on the document ID.
    """
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )

    # NOTE: init_sessionは初回のみ呼び出せば良いが、すでにセッションが存在するとis_initial_sessionの判定ができないので、毎回呼ぶ
    # if is_initial_session is True:
    upload_result = DocumentUploadResult.from_json_file(req.document_output_path)

    dialogue_planner.init_session(
        session_data_service=session_data_service,
        document_reader_result=upload_result.document_reader_result,
        dialogue_plan=upload_result.dialogue_plan,
    )

    background_tasks.add_task(
        _run_update_dialogue_plan,
        session_id,
        req.user_name,
        req.user_department,
        req.start_page,
    )
    return "OK"


def _run_update_dialogue_plan(
    session_id: str,
    user_name: str,
    user_department: str,
    start_page,
):
    """
    Background task to update the dialogue plan.
    """
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=user_name,
        user_department=user_department,
    )
    dialogue_planner.update_dialogue_plan(
        session_data_service=session_data_service,
        start_page=start_page,
    )


class ChatReadyRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str


class ChatReadyResponse(BaseModel):
    is_chat_ready: bool


@select_page_router.get("/{session_id}/is-chat-ready")
async def is_chat_ready(session_id: str, req: ChatReadyRequest) -> ChatReadyResponse:
    """
    Endpoint to check if chat is ready for a session using dialogue_planner.
    """
    session_data_service = create_session_data_service(
        session_id=session_id,
        user_name=req.user_name,
        user_department=req.user_department,
    )
    
    is_ready = dialogue_planner.is_chat_ready(session_data_service)
    
    return ChatReadyResponse(is_chat_ready=is_ready)
