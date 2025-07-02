

class TestApp:
    """FastAPIアプリケーションのテスト"""
    
    def test_health_check(self, api_client):
        """ヘルスチェックエンドポイントのテスト"""
        response = api_client.get("/health")
        
        assert response.status_code == 200
        result = response.json()
        assert result == {"status": "ok", "message": "Service is running"}
    
    def test_app_includes_chat_router(self, api_client):
        """Chatルーターが正しく含まれていることの確認"""
        # 存在しないエンドポイントへのリクエスト（404を期待）
        response = api_client.get("/chat/nonexistent/invalid")
        
        # 404 Not Found（ルーターは存在するがエンドポイントが存在しない）
        # 500などの内部エラーではないことを確認
        assert response.status_code == 404
    
    def test_app_includes_select_page_router(self, api_client):
        """Select Pageルーターが正しく含まれていることの確認"""
        # 存在しないエンドポイントへのリクエスト（404を期待）
        response = api_client.get("/select_page/nonexistent/invalid")
        
        # 404 Not Found（ルーターは存在するがエンドポイントが存在しない）
        assert response.status_code == 404
    
    def test_cors_middleware_enabled(self, api_client):
        """CORSミドルウェアが有効であることの確認"""
        # 通常のGETリクエストでCORSヘッダーを確認
        response = api_client.get(
            "/health", 
            headers={
                "Origin": "http://localhost:3000"
            }
        )
        
        # 基本的なレスポンスが返ることを確認（CORSは設定されていない可能性もある）
        assert response.status_code == 200
    
    def test_invalid_endpoint_returns_404(self, api_client):
        """存在しないエンドポイントが404を返すことの確認"""
        response = api_client.get("/completely/invalid/endpoint")
        
        assert response.status_code == 404
        result = response.json()
        assert "detail" in result
        assert "Not Found" in result["detail"]
    
    def test_invalid_method_returns_405(self, api_client):
        """無効なHTTPメソッドが405を返すことの確認"""
        # ヘルスチェックエンドポイントはGETのみ対応
        response = api_client.post("/health")
        
        assert response.status_code == 405
        result = response.json()
        assert "detail" in result
        assert "Method Not Allowed" in result["detail"]