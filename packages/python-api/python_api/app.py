import os
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .generated.rpc.router import router

from .handlers import register_handlers

register_handlers()

app = FastAPI(
    title="RPC API",
    description="Type-safe RPC API generated from Zod schemas",
    version="1.0.0"
)

if os.getenv("ENVIRONMENT") == "development":
  # CORS設定（開発用）
  app.add_middleware(
      CORSMiddleware,
      allow_origins=["*"],
      allow_methods=["*"],
      allow_headers=["*"],
  )

# RPCルーターを登録
app.include_router(router)

@app.get("/health")
async def health():
    """ヘルスチェック"""
    return {"status": "ok"}


class HealthCheckFilter(logging.Filter):
    "/healthエンドポイントの200応答ログをフィルタする"

    def filter(self, record: logging.LogRecord) -> bool:
        is200 = record.getMessage().endswith("200")
        isHealth = record.getMessage().find("/health") != -1
        return not (is200 and isHealth)


logging.getLogger("uvicorn.access").addFilter(HealthCheckFilter())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)
