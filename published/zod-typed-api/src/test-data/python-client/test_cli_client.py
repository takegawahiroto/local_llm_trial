import sys
sys.path.insert(0, ".")
from test_client import TestAPICLIClient

def test_cli_client():
    try:
        client = TestAPICLIClient(["node", "{{CLI_RUNNER_PATH}}"])
        
        # addエンドポイントをテスト
        from test_client import AddInput
        add_result = client.add(AddInput(a=15, b=25))
        assert add_result.result == 40, f"Expected 40, got {add_result.result}"
        
        # helloエンドポイントをテスト
        from test_client import HelloInput
        hello_result = client.hello(HelloInput(name="CLI"))
        assert hello_result.msg == "hello CLI", f"Expected 'hello CLI', got {hello_result.msg}"
        
        print("All CLI client tests passed!")
    except Exception as e:
        print(f"Test failed: {e}")
        sys.exit(1)

if __name__ == "__main__":
    test_cli_client()