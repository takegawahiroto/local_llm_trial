from fastapi import FastAPI
from .router_chat import chat_router
from .router_select_page import select_page_router


app = FastAPI()


@app.get("/health")
async def health_check():
    """
    Health check endpoint to verify the service is running.
    """
    return {"status": "ok", "message": "Service is running"}


app.include_router(chat_router, prefix="/chat")
app.include_router(select_page_router, prefix="/select_page")
