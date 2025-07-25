from __future__ import annotations
from .generated.rpc.router import register
from .generated.rpc.models import ResultItem, SearchInput, SearchOutput


async def search(params: SearchInput) -> SearchOutput:
    """
    # Searchの実装

    Args:
        params: SearchInput - 入力パラメータ

    Returns:
        SearchOutput - 処理結果
    """
    limit = int(params.limit) if params.limit is not None else 10

    # ダミー実装
    items = [
        ResultItem(
            id=str(i),
            content=f"Content for item {i}",
            score=float(i) / limit,
            title=f"Title {i}",
        )
        for i in range(limit)
    ]
    return SearchOutput(result=items)


def register_handlers():
    """ハンドラーを登録"""
    register("search")(search)
