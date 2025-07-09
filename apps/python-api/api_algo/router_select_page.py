from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

from api_algo.internal_api_client import Status1

from .adapters import (
    create_session_data_service,
    dialogue_planner,
    load_document_upload_result,
    request_update_chat_session_status,
)


select_page_router = APIRouter()


class DocumentSelectablePagesRequest(BaseModel):
    document_output_path: str
    image_base_path: str
    image_api_base_url: str


class DocumentContentPage(BaseModel):
    page_number: int
    image_path: str
    content_markdown: str


class DocumentSelectablePagesResponse(BaseModel):
    pages: list[DocumentContentPage]


thread_pool = ThreadPoolExecutor(max_workers=4)


@select_page_router.post("/{session_id}/get_pages")
async def get_selectable_pages(
    session_id: str,
    req: DocumentSelectablePagesRequest,
) -> DocumentSelectablePagesResponse:
    """
    Endpoint to retrieve selectable pages for a document by its ID.
    """
    result = load_document_upload_result(req.document_output_path)
    page_numbers = result.get_page_numbers()

    page_contents = []
    for page in sorted(page_numbers):
        page_content = result.get_page_content(page_number=page)
        page_image_full = result.get_page_image_path(page_number=page)

        if not page_image_full:
            page_image_full = ""

        if req.image_base_path in page_image_full:
            relative_image_path = page_image_full.replace(req.image_base_path, "", 1)
            image_src = req.image_api_base_url + relative_image_path
        else:
            image_src = page_image_full

        page_contents.append(
            DocumentContentPage(
                page_number=page,
                image_path=image_src,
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
    upload_result = load_document_upload_result(req.document_output_path)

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
    print(
        f"Updating dialogue plan for session {session_id} starting at page {start_page}"
    )
    request_update_chat_session_status(session_id, Status1.PROCESSING)
    try:
        dialogue_planner.update_dialogue_plan(
            session_data_service=session_data_service,
            start_page=start_page,
        )
    finally:
        print(f"Dialogue plan updated for session {session_id}")
        request_update_chat_session_status(session_id, Status1.READY)


class ChatReadyRequest(BaseModel):
    user_id: str
    user_name: str
    user_department: str


class ChatReadyResponse(BaseModel):
    is_chat_ready: bool


@select_page_router.post("/{session_id}/is-chat-ready")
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
