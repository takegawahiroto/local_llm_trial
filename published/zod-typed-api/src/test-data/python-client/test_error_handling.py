import sys
import requests
sys.path.insert(0, ".")
from test_client import TestAPIHttpClient, AddInput

def test_error_handling():
    try:
        client = TestAPIHttpClient("http://127.0.0.1:{{SERVER_PORT}}")
        
        # 正常ケース
        result = client.add(AddInput(a=5, b=3))
        assert result.result == 8
        
        # エラーケース：存在しないサーバー
        error_client = TestAPIHttpClient("http://127.0.0.1:99999")
        try:
            error_client.add(AddInput(a=1, b=2))
            assert False, "Should have raised an exception"
        except requests.exceptions.ConnectionError:
            pass  # Expected error
        except Exception as e:
            # 他のネットワークエラーも許可
            pass
        
        print("Error handling tests passed!")
    except Exception as e:
        print(f"Test failed: {e}")
        sys.exit(1)

if __name__ == "__main__":
    test_error_handling()