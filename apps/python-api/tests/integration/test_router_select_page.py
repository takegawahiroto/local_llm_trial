import pytest
from unittest.mock import Mock, patch
from knowledge_transfer import DocumentUploadResult


@pytest.fixture
def mock_document_upload_result_select():
    """Select Page用DocumentUploadResultのモック"""
    mock_result = Mock(spec=DocumentUploadResult)

    # document_reader_result のモック
    mock_doc_reader = Mock()
    mock_page1 = Mock()
    mock_page1.page_number = 1
    mock_page1.content = "選択ページ1の内容"
    mock_page1.image_path = "/mock/parse_document/images/page1.png"

    mock_page2 = Mock()
    mock_page2.page_number = 2
    mock_page2.content = "選択ページ2の内容"
    mock_page2.image_path = "/mock/parse_document/images/page2.png"

    mock_doc_reader.pages = [mock_page1, mock_page2]
    mock_result.document_reader_result = mock_doc_reader

    # dialogue_plan のモック
    mock_dialogue_plan = Mock()
    mock_question = Mock()
    mock_question.id = "select-q1"
    mock_question.content = "選択用質問"
    mock_question.page_number = 1
    mock_dialogue_plan.questions = [mock_question]
    mock_result.dialogue_plan = mock_dialogue_plan

    # メソッドのモック
    mock_result.get_page_numbers.return_value = [1, 2]
    mock_result.get_page_content.side_effect = (
        lambda page_number: f"選択ページ{page_number}の内容"
    )
    mock_result.get_page_image_path.side_effect = (
        lambda page_number: f"/mock/parse_document/images/page{page_number}.png"
    )

    return mock_result


@pytest.fixture
def mock_dialogue_planner():
    """GUIDialoguePlannerのモック"""
    mock_planner = Mock()
    mock_planner.init_session.return_value = None
    mock_planner.update_dialogue_plan.return_value = None
    mock_planner.is_chat_ready.return_value = True
    return mock_planner


@pytest.fixture
def mock_session_data_service_select():
    """Select Page用S3SessionDataServiceのモック"""
    mock_service = Mock()
    mock_service.save.return_value = None
    mock_service.get.return_value = "選択用モックデータ"
    return mock_service


class TestSelectPageRouter:
    """Select Page関連エンドポイントのテスト"""

    @patch("api_algo.router_select_page.load_document_upload_result")
    def test_get_selectable_pages(
        self, mock_from_json, api_client, mock_document_upload_result_select
    ):
        """選択可能ページ取得エンドポイントのテスト"""
        # モック設定
        mock_from_json.return_value = mock_document_upload_result_select

        # リクエスト（POSTエンドポイント）
        request_data = {
            "document_output_path": "/mock/path/select_document.json",
            "image_base_path": "/mock/parse_document/images/",
            "image_api_base_url": "http://localhost:8000/images/"
        }

        response = api_client.post(
            "/select_page/test-select-session/get_pages", json=request_data
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert "pages" in result
        assert len(result["pages"]) == 2

        # ページ1確認
        page1 = result["pages"][0]
        assert page1["page_number"] == 1
        assert page1["content_markdown"] == "選択ページ1の内容"
        assert page1["image_path"] == "http://localhost:8000/images/page1.png"

        # ページ2確認
        page2 = result["pages"][1]
        assert page2["page_number"] == 2
        assert page2["content_markdown"] == "選択ページ2の内容"
        assert page2["image_path"] == "http://localhost:8000/images/page2.png"

        # モック呼び出し確認
        mock_from_json.assert_called_once_with("/mock/path/select_document.json")
        mock_document_upload_result_select.get_page_numbers.assert_called_once()

    @patch("api_algo.router_select_page.create_session_data_service")
    @patch("api_algo.router_select_page.load_document_upload_result")
    @patch("api_algo.router_select_page.dialogue_planner")
    def test_select_page_for_chat(
        self,
        mock_planner,
        mock_from_json,
        mock_create_service,
        api_client,
        mock_document_upload_result_select,
        mock_session_data_service_select,
    ):
        """チャット用ページ選択エンドポイントのテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service_select
        mock_from_json.return_value = mock_document_upload_result_select

        # リクエスト
        response = api_client.post(
            "/select_page/test-select-session-002",
            json={
                "user_id": "select-user-001",
                "user_name": "選択ユーザー",
                "user_department": "選択部",
                "chat_session_id": "chat-session-001",
                "document_output_path": "/mock/path/chat_document.json",
                "start_page": 2,
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        assert response.json() == "OK"

        # モック呼び出し確認
        mock_create_service.assert_called_with(
            session_id="test-select-session-002",
            user_name="選択ユーザー",
            user_department="選択部",
        )
        mock_from_json.assert_called_once_with("/mock/path/chat_document.json")
        mock_planner.init_session.assert_called_once_with(
            session_data_service=mock_session_data_service_select,
            document_reader_result=mock_document_upload_result_select.document_reader_result,
            dialogue_plan=mock_document_upload_result_select.dialogue_plan,
        )

    def test_get_selectable_pages_image_path_processing(self, api_client):
        """画像パス処理のテスト"""
        # 複雑な画像パスのモック
        mock_result = Mock(spec=DocumentUploadResult)
        mock_result.get_page_numbers.return_value = [1, 2, 3]

        def mock_get_page_content(page_number):
            return f"ページ{page_number}の内容"

        def mock_get_page_image_path(page_number):
            # 様々な画像パスパターンをテスト - image_base_pathが含まれるパスを使用
            paths = {
                1: "/complex/path/parse_document/images/page1.png",
                2: "/another/parse_document/images/sub/page2.jpg",
                3: "/simple/parse_document/images/page3.gif",
            }
            return paths.get(page_number, "/default/parse_document/images/default.png")

        mock_result.get_page_content.side_effect = mock_get_page_content
        mock_result.get_page_image_path.side_effect = mock_get_page_image_path

        with patch(
            "api_algo.router_select_page.load_document_upload_result"
        ) as mock_from_json:
            mock_from_json.return_value = mock_result

            # リクエスト（POSTエンドポイント）
            request_data = {
                "document_output_path": "/mock/path/image_test.json",
                "image_base_path": "parse_document/images/",
                "image_api_base_url": "http://localhost:8000/api/images/"
            }

            response = api_client.post(
                "/select_page/image-path-test/get_pages", json=request_data
            )

            # レスポンス確認
            assert response.status_code == 200
            result = response.json()
            assert len(result["pages"]) == 3

            # 画像パス変換確認（base_pathに基づいてAPI URLが生成される）
            # /complex/path/parse_document/images/page1.png -> parse_document/images/ が削除され -> /complex/path/page1.png
            assert result["pages"][0]["image_path"] == "http://localhost:8000/api/images//complex/path/page1.png"
            # /another/parse_document/images/sub/page2.jpg -> parse_document/images/ が削除され -> /another/sub/page2.jpg
            assert result["pages"][1]["image_path"] == "http://localhost:8000/api/images//another/sub/page2.jpg"
            # /simple/parse_document/images/page3.gif -> parse_document/images/ が削除され -> /simple/page3.gif
            assert result["pages"][2]["image_path"] == "http://localhost:8000/api/images//simple/page3.gif"

    @patch("api_algo.router_select_page.create_session_data_service")
    @patch("api_algo.router_select_page.load_document_upload_result")
    @patch("api_algo.router_select_page.dialogue_planner")
    def test_select_page_background_task_execution(
        self,
        mock_planner,
        mock_from_json,
        mock_create_service,
        api_client,
        mock_document_upload_result_select,
        mock_session_data_service_select,
    ):
        """バックグラウンドタスクの実行テスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service_select
        mock_from_json.return_value = mock_document_upload_result_select

        # update_dialogue_plan の呼び出しを追跡
        call_args_list = []

        def track_update_calls(*args, **kwargs):
            call_args_list.append((args, kwargs))
            return None

        mock_planner.update_dialogue_plan.side_effect = track_update_calls

        # リクエスト
        response = api_client.post(
            "/select_page/background-test-session",
            json={
                "user_id": "bg-user",
                "user_name": "バックグラウンドユーザー",
                "user_department": "BG部",
                "chat_session_id": "bg-chat-session",
                "document_output_path": "/mock/path/bg_document.json",
                "start_page": 3,
            },
        )

        # レスポンス確認（即座に返る）
        assert response.status_code == 200
        assert response.json() == "OK"

        # 注意: バックグラウンドタスクの実際の実行は非同期のため
        # ここではタスクが登録されたことのみ確認
        # 実際のupdate_dialogue_plan呼び出しは別スレッドで実行される

    @patch("api_algo.router_select_page.create_session_data_service")
    @patch("api_algo.router_select_page.dialogue_planner")
    def test_is_chat_ready(
        self,
        mock_planner,
        mock_create_service,
        api_client,
        mock_session_data_service_select,
    ):
        """チャット準備完了チェックエンドポイントのテスト"""
        # モック設定
        mock_create_service.return_value = mock_session_data_service_select
        mock_planner.is_chat_ready.return_value = True

        # リクエスト（POSTエンドポイント）
        response = api_client.post(
            "/select_page/chat-ready-test-session/is-chat-ready",
            json={
                "user_id": "ready-user-001",
                "user_name": "準備完了ユーザー",
                "user_department": "準備部",
            },
        )

        # レスポンス確認
        assert response.status_code == 200
        result = response.json()
        assert "is_chat_ready" in result
        assert result["is_chat_ready"] is True

        # モック呼び出し確認
        mock_create_service.assert_called_once_with(
            session_id="chat-ready-test-session",
            user_name="準備完了ユーザー",
            user_department="準備部",
        )
        mock_planner.is_chat_ready.assert_called_once_with(mock_session_data_service_select)

