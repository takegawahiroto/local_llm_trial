from tempfile import NamedTemporaryFile
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

from knowledge_transfer import (
    DocumentUploadResult,
)

from api_algo.adapters import create_session_data_service, dialogue_planner


select_page_router = APIRouter()


class DocumentSelectablePagesRequest(BaseModel):
    document_json: str


class DocumentContentPage(BaseModel):
    page_number: int
    image_path: str
    content_markdown: str


class DocumentSelectablePagesResponse(BaseModel):
    pages: list[DocumentContentPage]


thread_pool = ThreadPoolExecutor(max_workers=4)


@select_page_router.get("/{session_id}")
async def get_selectable_pages(
    _session_id: str,
    req: DocumentSelectablePagesRequest,
) -> DocumentSelectablePagesResponse:
    """
    Endpoint to retrieve selectable pages for a document by its ID.
    """
    with NamedTemporaryFile() as temp_file:
        temp_file.write(req.document_json.encode("utf-8"))
        temp_file.flush()
        result = DocumentUploadResult.from_json_file(temp_file.name)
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
    document_json: str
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
    with NamedTemporaryFile() as temp_file:
        temp_file.write(req.document_json.encode())
        temp_file.flush()
        upload_result = DocumentUploadResult.from_json_file(temp_file.name)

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
