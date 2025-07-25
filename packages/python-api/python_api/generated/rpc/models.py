# DO NOT EDIT: This file is auto-generated

from __future__ import annotations

from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, RootModel


class InternalAPIModels(RootModel[Any]):
    root: Any


class SearchInput(BaseModel):
    model_config = ConfigDict(
        extra='forbid',
    )
    query: str
    limit: Optional[float] = 10
    offset: Optional[float] = 0


class ResultItem(BaseModel):
    model_config = ConfigDict(
        extra='forbid',
    )
    id: str
    title: str
    content: str
    score: float


class SearchOutput(BaseModel):
    model_config = ConfigDict(
        extra='forbid',
    )
    result: List[ResultItem]
