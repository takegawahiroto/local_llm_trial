import sys
import time
import requests
import subprocess
import json
from pathlib import Path

def test_fastapi_server():
    """生成されたFastAPIサーバーが正しく動作するかテスト"""
    
    # FastAPIサーバーを起動
    server_process = subprocess.Popen([
        sys.executable, "-m", "uvicorn", 
        "generated.rpc.app:app", 
        "--host", "127.0.0.1", 
        "--port", "{{FASTAPI_PORT}}"
    ], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    
    try:
        # サーバー起動を待機
        time.sleep(3)
        base_url = "http://127.0.0.1:{{FASTAPI_PORT}}"
        
        # addエンドポイントをテスト
        add_response = requests.post(f"{base_url}/rpc", json={
            "functionName": "add",
            "params": {"a": 10, "b": 20}
        })
        assert add_response.status_code == 200
        add_result = add_response.json()
        assert add_result["data"]["result"] == 30
        print("✅ add endpoint test passed")
        
        # helloエンドポイントをテスト
        hello_response = requests.post(f"{base_url}/rpc", json={
            "functionName": "hello", 
            "params": {"name": "FastAPI"}
        })
        assert hello_response.status_code == 200
        hello_result = hello_response.json()
        assert hello_result["data"]["msg"] == "hello FastAPI"
        print("✅ hello endpoint test passed")
        
        # 無効なエンドポイントのテスト
        invalid_response = requests.post(f"{base_url}/rpc", json={
            "functionName": "invalid",
            "params": {}
        })
        assert invalid_response.status_code == 500
        print("✅ invalid endpoint test passed")
        
        print("All FastAPI server tests passed!")
        
    finally:
        # サーバーを停止
        server_process.terminate()
        server_process.wait()

if __name__ == "__main__":
    test_fastapi_server()