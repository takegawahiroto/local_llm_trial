from typing import Any

from pydantic import BaseModel, Field


class UIResult(BaseModel):
    """対話UIで表示する結果"""

    response: str | None = Field(default=None, description="ユーザーに返答するテキスト")
    display_text: str | None = Field(default=None, description="UIに表示するテキスト")
    is_finished: bool = Field(default=False, description="対話がすべて終了したかどうか")

    # 思考過程の記録用、UIには表示しないので保管場所は別途考える
    metadata: dict[str, Any] | None = Field(
        default_factory=dict, description="メタデータ"
    )

    def model_post_init(self, __context: Any) -> None:
        # nullの場合は空文字にする
        if self.display_text is None:
            self.display_text = ""

        if self.response is None:
            self.response = ""
