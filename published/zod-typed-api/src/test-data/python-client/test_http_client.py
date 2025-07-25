import sys
import json

sys.path.insert(0, ".")
from test_client import TestAPIHttpClient


def test_http_client():
    try:
        client = TestAPIHttpClient("http://127.0.0.1:{{SERVER_PORT}}")

        # addエンドポイントをテスト
        from test_client import AddInput

        add_result = client.add(AddInput(a=10, b=20))
        assert add_result.result == 30, f"Expected 30, got {add_result.result}"

        # helloエンドポイントをテスト
        from test_client import HelloInput

        hello_result = client.hello(HelloInput(name="Python"))
        assert hello_result.msg == "hello Python", (
            f"Expected 'hello Python', got {hello_result.msg}"
        )

        print("All HTTP client tests passed!")
    except Exception as e:
        print(f"Test failed: {e}")
        sys.exit(1)


if __name__ == "__main__":
    test_http_client()

