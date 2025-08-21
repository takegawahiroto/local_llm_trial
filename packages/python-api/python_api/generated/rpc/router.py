from __future__ import annotations
import logging
from fastapi import APIRouter, HTTPException
from typing import Callable, Any, TypeVar, Protocol
from pydantic import BaseModel, ValidationError
from .models import (
  SearchInput,
  SearchOutput
)

log = logging.getLogger(__name__)
router = APIRouter()

# RPC関数の型定義
F = TypeVar('F', bound=Callable)

class RpcRequest(BaseModel):
    functionName: str
    params: dict[str, Any]

class RpcResponse(BaseModel):
    data: Any | None = None

# ハンドラーの型定義（型ヒント用）

class Search_Handler(Protocol):
    async def __call__(self, params: SearchInput) -> SearchOutput: ...

# 登録された関数
_handlers: dict[str, Callable] = {}

def register(name: str) -> Callable[[F], F]:
    """デコレータとして使用"""
    def decorator(func: F) -> F:
        _handlers[name] = func
        return func
    return decorator

@router.post("/rpc", response_model=RpcResponse)
async def rpc_endpoint(request: RpcRequest) -> RpcResponse:
    """統一RPCエンドポイント"""
    if request.functionName not in _handlers:
        raise HTTPException(status_code=404, detail=f"Function '{request.functionName}' not found")
    
    handler = _handlers[request.functionName]
    log.debug(f"Handling request for function: {request.functionName}, handler: {handler}")
    
    try:
        if request.functionName == "search":
            params = SearchInput(**request.params)
            result = await handler(params)
            if isinstance(result, SearchOutput):
                return RpcResponse(data=result.model_dump())
            else:
                validated = SearchOutput(**result)
                return RpcResponse(data=validated.model_dump())

    except ValidationError as e:
        log.error(f"Validation error: {e.errors()}", exc_info=True)
        raise HTTPException(status_code=400, detail=f"Validation error: {e.errors()}")
    except Exception as e:
        log.error(f"Error processing request: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

    raise HTTPException(status_code=500, detail="Unknown error occurred")
    
