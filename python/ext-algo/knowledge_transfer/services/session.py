# 本番ではSWEに連携いただくが、ローカルテスト用に準備
import json
import os
from abc import ABC, abstractmethod
from datetime import datetime
from typing import TypedDict


class UserInfo(TypedDict):
    department: str
    name: str


# アルゴモジュールの初期化時に下記のIFを満たすオブジェクトを受け取って使うようにして頂く
class SessionDataService(ABC):
    @abstractmethod
    def save(self, key: str, value: str):
        pass  # 実環境ではS3/DynamoDBに保存

    @abstractmethod
    def get(self, key: str) -> str | None:
        pass  # 実環境ではS3/DynamoDBから取得

    @abstractmethod
    def save_user_info(self, user_info: UserInfo):
        pass

    @abstractmethod
    def get_user_info(self) -> UserInfo | None:
        pass


class LocalSessionDataService(SessionDataService):
    def __init__(self, file_map: dict[str, str]):
        self.data = {}
        self.file_map = file_map
        for key, path in self.file_map.items():
            if not os.path.exists(path):
                with open(path, "w") as f:
                    json.dump(
                        {"create_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}, f
                    )

    def save(self, key: str, value: str):
        path = self.file_map.get(key, None)
        if path is None:
            raise ValueError(f"key {key} is not found in file_map")
        with open(path, "w") as f:
            f.write(value)

    def get(self, key: str) -> str | None:
        path = self.file_map[key]
        with open(path, "r") as f:
            return f.read()

    def save_user_info(self, user_info: UserInfo):
        path = self.file_map["user_info"]
        with open(path, "w") as f:
            json.dump(user_info, f)

    def get_user_info(self) -> UserInfo | None:
        path = self.file_map.get("user_info", None)
        if path is None:
            return None
        if not os.path.exists(path):
            return None
        with open(path, "r") as f:
            return json.load(f)
