import pytest
from unittest.mock import Mock, patch
from knowledge_transfer import DocumentUploadResult, DialogueRunner


@pytest.fixture
def mock_document_upload_result():
    """DocumentUploadResultのモック"""
    mock_result = Mock(spec=DocumentUploadResult)

    # document_reader_result のモック
    mock_doc_reader = Mock()
    mock_page = Mock()
    mock_page.page_number = 1
    mock_page.content = "モックページ内容"
    mock_page.image_path = "/mock/path/page1.png"
    mock_doc_reader.pages = [mock_page]
    mock_result.document_reader_result = mock_doc_reader

    # dialogue_plan のモック
    mock_dialogue_plan = Mock()
    mock_question = Mock()
    mock_question.id = "mock-q1"
    mock_question.content = "モック質問"
    mock_question.page_number = 1
    mock_dialogue_plan.questions = [mock_question]
    mock_result.dialogue_plan = mock_dialogue_plan

    # メソッドのモック
    mock_result.get_page_numbers.return_value = [1, 2, 3]
    mock_result.get_page_content.return_value = "モックページ内容"
    mock_result.get_page_image_path.return_value = "/mock/path/page1.png"

    return mock_result


@pytest.fixture
def mock_dialogue_runner():
    """DialogueRunnerのモック"""
    mock_runner = Mock(spec=DialogueRunner)
    mock_runner.is_chat_ready.return_value = True
    mock_runner.get_page_numbers_to_display.return_value = [1, 2]

    # chat_completion のレスポンス
    mock_chat_result = Mock()
    mock_chat_result.response = "モック回答"
    mock_chat_result.display_text = "モック表示テキスト"
    mock_chat_result.is_finished = False
    mock_runner.chat_completion.return_value = mock_chat_result

    # get_result_as_csv_string のレスポンス
    mock_runner.get_result_as_csv_string.return_value = (
        "session_id,user_message,response\\ntest,hello,world"
    )

    return mock_runner


@pytest.fixture
def mock_session_data_service():
    """S3SessionDataServiceのモック"""
    mock_service = Mock()
    mock_service.save.return_value = None
    mock_service.get.return_value = "モックデータ"
    return mock_service


class TestChatRouter:
    """Chat関連エンドポイントのテスト"""

    @patch("api_algo.router_chat.create_session_data_service")
    @patch("api_algo.router_chat.load_document_upload_result")
    @patch("api_algo.router_chat.DialogueRunner")
    def test_chat_prepare_init_session(
        self,
        mock_dialogue_runner_class,
        mock_load_doc,
        mock_create_service,
        api_client,
        mock_document_upload_result,
        mock_dialogue_runner,
        mock_session_data_service,
    ):
        """チャット準備エンドポイント（セッション初期化）のテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service
        mock_load_doc.return_value = mock_document_upload_result
        mock_dialogue_runner_class.return_value = mock_dialogue_runner

        # リクエスト
        response = api_client.post(
            "/chat/test-session-001/prepare",
            json={
                "user_id": "user-001",
                "user_name": "テストユーザー",
                "user_department": "開発部",
                "init_session": True,
                "document_output_path": "/mock/path/document.json",
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert result["is_chat_ready"] is True

        # モック呼び出し確認
        mock_create_service.assert_called_once_with(
            session_id="test-session-001",
            user_name="テストユーザー",
            user_department="開発部",
        )
        mock_load_doc.assert_called_once_with("/mock/path/document.json")
        mock_dialogue_runner.init_session.assert_called_once()
        mock_dialogue_runner.is_chat_ready.assert_called_once()

    @patch("api_algo.router_chat.create_session_data_service")
    @patch("api_algo.router_chat.DialogueRunner")
    def test_chat_prepare_no_init(
        self,
        mock_dialogue_runner_class,
        mock_create_service,
        api_client,
        mock_dialogue_runner,
        mock_session_data_service,
    ):
        """チャット準備エンドポイント（セッション初期化なし）のテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service
        mock_dialogue_runner_class.return_value = mock_dialogue_runner

        # リクエスト
        response = api_client.post(
            "/chat/test-session-002/prepare",
            json={
                "user_id": "user-002",
                "user_name": "テストユーザー2",
                "user_department": "QA部",
                "init_session": False,
                "document_output_path": "/mock/path/document.json",
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert result["is_chat_ready"] is True

        # init_session が呼ばれていないことを確認
        mock_dialogue_runner.init_session.assert_not_called()
        mock_dialogue_runner.is_chat_ready.assert_called_once()

    @patch("api_algo.router_chat.create_session_data_service")
    @patch("api_algo.router_chat.load_document_upload_result")
    @patch("api_algo.router_chat.DialogueRunner")
    def test_get_document_for_chat(
        self,
        mock_dialogue_runner_class,
        mock_load_doc,
        mock_create_service,
        api_client,
        mock_document_upload_result,
        mock_dialogue_runner,
        mock_session_data_service,
    ):
        """チャット用ドキュメント取得エンドポイントのテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service
        mock_load_doc.return_value = mock_document_upload_result
        mock_dialogue_runner_class.return_value = mock_dialogue_runner

        # リクエスト（FastAPIではGETエンドポイントでもBodyが必要な場合がある）
        request_data = {
            "user_id": "user-003",
            "user_name": "ドキュメントユーザー",
            "user_department": "営業部",
            "document_output_path": "/mock/path/document.json",
            "image_base_path": "/mock/images/",
            "image_api_base_url": "http://localhost:8080/api/images/",
        }

        response = api_client.request(
            "POST", "/chat/test-session-003/get_document", json=request_data
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert "document_markdown" in result
        assert isinstance(result["document_markdown"], str)

        # モック呼び出し確認
        mock_load_doc.assert_called_once_with("/mock/path/document.json")
        mock_dialogue_runner.get_page_numbers_to_display.assert_called_once()
        mock_document_upload_result.get_page_numbers.assert_called_once()

    @patch("api_algo.router_chat.create_session_data_service")
    @patch("api_algo.router_chat.DialogueRunner")
    def test_chat_with_document(
        self,
        mock_dialogue_runner_class,
        mock_create_service,
        api_client,
        mock_dialogue_runner,
        mock_session_data_service,
    ):
        """ドキュメントとのチャットエンドポイントのテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service
        mock_dialogue_runner_class.return_value = mock_dialogue_runner

        # リクエスト
        response = api_client.post(
            "/chat/test-session-004/completion",
            json={
                "user_id": "user-004",
                "user_name": "チャットユーザー",
                "user_department": "マーケティング部",
                "user_message": "テスト質問です",
                "is_reloaded": False,
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert "messages" in result
        assert len(result["messages"]) == 2

        # ユーザーメッセージ確認
        user_msg = result["messages"][0]
        assert user_msg["role"] == "user"
        assert user_msg["content"] == "テスト質問です"

        # アシスタントメッセージ確認
        assistant_msg = result["messages"][1]
        assert assistant_msg["role"] == "assistant"
        assert assistant_msg["content"] == "モック回答"
        assert assistant_msg["display_text"] == "モック表示テキスト"
        assert assistant_msg["chat_finished"] is False

        # モック呼び出し確認
        mock_dialogue_runner.chat_completion.assert_called_once_with(
            user_message="テスト質問です",
            is_reloaded=False,
            session_data_service=mock_session_data_service,
        )

    @patch("api_algo.router_chat.create_session_data_service")
    @patch("api_algo.router_chat.DialogueRunner")
    def test_export_summary(
        self,
        mock_dialogue_runner_class,
        mock_create_service,
        api_client,
        mock_dialogue_runner,
        mock_session_data_service,
    ):
        """サマリーエクスポートエンドポイントのテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service
        mock_dialogue_runner_class.return_value = mock_dialogue_runner

        # リクエスト
        response = api_client.post(
            "/chat/test-session-005/summary",
            json={
                "user_id": "user-005",
                "user_name": "サマリーユーザー",
                "user_department": "管理部",
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert "summary" in result
        assert (
            result["summary"] == "session_id,user_message,response\\ntest,hello,world"
        )

        # モック呼び出し確認
        mock_dialogue_runner.get_result_as_csv_string.assert_called_once_with(
            mock_session_data_service
        )

