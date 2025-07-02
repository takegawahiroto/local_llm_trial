import { beforeEach, describe, expect, test } from "vitest";
import {
  ChatSessionNotFoundError,
  ChatSessionPermissionDeniedError,
  ChatValidationError,
  MessageCorrectionError,
} from "../domain/chat/index.js";
import { MockAIChatModule } from "../infra/ports/ai-module/mock-ai-module.js";
import { MockTextCorrectionPort } from "../infra/ports/text-correction/mock-text-correction.js";
import type { ChatSessionUseCase } from "./chat-session-manage.js";
import type { ChatWithAIUseCase } from "./chat-with-ai.js";
import type { DocumentManagementUseCase } from "./document-manage.js";
import type { DocumentUploadUseCase } from "./document-upload.js";
import { createTestFile, setupDbAndContainer } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Chat", () => {
  let userUseCase: UserProfileUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let documentManagementUseCase: DocumentManagementUseCase;
  let chatSessionUseCase: ChatSessionUseCase;
  let aiChatUseCase: ChatWithAIUseCase;
  let testFilePath: string;

  let mockAIChatPort: MockAIChatModule;
  let mockTextCorrectionPort: MockTextCorrectionPort;

  // 共通のユーザー作成関数
  let userIdCounter = 0;
  const createTestUser = async (name = "テストユーザー") => {
    userIdCounter++;
    return await userUseCase.upsertUser({
      id: `test-user-${userIdCounter}`,
      name,
      roles: ["expert"],
      department: "テスト部",
    });
  };

  // 共通のドキュメント作成・分析完了設定関数
  const createAndCompleteDocument = async (userId: string) => {
    const uploadInput = {
      ownerId: userId,
      tempLocalFilePath: testFilePath,
      title: "テストドキュメント",
    };

    const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

    // ドキュメント分析を完了状態に設定
    await documentManagementUseCase.updateAnalysisResult({
      documentId,
      result: {
        status: "COMPLETED",
        outputJsonPath: "/test/output/path",
        summary: "Test document summary",
        imageBasePath: "test/images/",
      },
    });
    return documentId;
  };

  // 共通のチャットセッション作成関数
  const createChatSession = async (userId: string, documentId: string) => {
    const sessionInput = {
      userId,
      documentId,
    };
    return await chatSessionUseCase.createChatSession(sessionInput);
  };

  // 完全なテストセットアップ関数（ユーザー + ドキュメント + セッション）
  const setupFullTestContext = async (userName = "テストユーザー") => {
    const userId = await createTestUser(userName);
    const documentId = await createAndCompleteDocument(userId);
    const sessionId = await createChatSession(userId, documentId);

    return { userId, documentId, sessionId };
  };

  beforeEach(async () => {
    const { tokens, container } = await setupDbAndContainer();

    mockAIChatPort = new MockAIChatModule();
    mockTextCorrectionPort = new MockTextCorrectionPort();
    container.overrideValue(tokens.aiModulePort, mockAIChatPort);
    container.overrideValue(tokens.textCorrectionPort, mockTextCorrectionPort);

    // Create use cases
    userUseCase = await container.resolve(tokens.userProfileUseCase);
    documentUploadUseCase = await container.resolve(tokens.documentUploadUseCase);
    chatSessionUseCase = await container.resolve(tokens.chatSessionUseCase);
    aiChatUseCase = await container.resolve(tokens.chatWithAIUseCase);
    documentManagementUseCase = await container.resolve(tokens.documentManagementUseCase);

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("AIChatUseCase", () => {
    test("sendMessage でメッセージを送信してAI応答を受信できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("メッセージテストユーザー");

      // メッセージ送信
      const messageInput = {
        sessionId,
        userId,
        humanMessage: "こんにちは",
      };

      const aiResponse = await aiChatUseCase.sendMessage(messageInput);

      expect(aiResponse.content).toBe("Mock AI response");
      expect(aiResponse.displayContent).toBe("Mock AI display response");
      expect(aiResponse.chatFinished).toBe(false);

      // メッセージが保存されていることを確認
      const messages = await aiChatUseCase.getMessagesBySessionId({ sessionId, userId });
      expect(messages).toHaveLength(2); // 人間のメッセージとAIの応答
      expect(messages[0].sender).toBe("HUMAN");
      expect(messages[0].content).toBe("こんにちは");
      expect(messages[1].sender).toBe("AI");
      expect(messages[1].content).toBe("Mock AI response\nMock AI display response");
    });

    test("存在しない対話セッションにメッセージ送信するとエラーになる", async () => {
      const userId = await createTestUser("エラーテストユーザー");

      // 存在しない対話セッションIDでメッセージ送信
      const messageInput = {
        sessionId: "non-existent-session-id",
        userId,
        humanMessage: "テストメッセージ",
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow(
        ChatSessionNotFoundError,
      );
    });

    test("他ユーザーの対話セッションにメッセージ送信するとエラーになる", async () => {
      const user1Id = await createTestUser("ユーザー1");
      const user2Id = await createTestUser("ユーザー2");

      const documentId = await createAndCompleteDocument(user1Id);
      const sessionId = await createChatSession(user1Id, documentId);

      // ユーザー2がメッセージ送信しようとするとエラー
      const messageInput = {
        sessionId,
        userId: user2Id,
        humanMessage: "テストメッセージ",
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow(
        ChatSessionPermissionDeniedError,
      );
    });

    test("メッセージ内容が10000文字を超えるとエラーになる", async () => {
      const { userId, sessionId } = await setupFullTestContext("バリデーションテストユーザー");

      // 10000文字を超えるメッセージ
      const longMessage = "a".repeat(10001);

      const messageInput = {
        sessionId,
        userId,
        humanMessage: longMessage,
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow(ChatValidationError);
    });

    test("correctMessage でメッセージを補正できる", async () => {
      const input = {
        userId: "test-user-id",
        message: "テスト メッセージ",
        context: {
          lastMessages: ["前のメッセージ1", "前のメッセージ2"],
          documentContent: "ドキュメント内容",
        },
      };

      const correctedMessage = await aiChatUseCase.correctText(input);

      expect(correctedMessage).toBe("Corrected: テスト メッセージ");
    });

    test("メッセージ補正で入力値が不正だとエラーになる", async () => {
      // メッセージが10000文字を超える
      const input2 = {
        userId: "test-user-id",
        message: "a".repeat(10001),
        context: {
          lastMessages: [],
          documentContent: "",
        },
      };

      await expect(aiChatUseCase.correctText(input2)).rejects.toThrow(ChatValidationError);

      // 直近メッセージが100件を超える
      const input3 = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: Array(101).fill("メッセージ"),
          documentContent: "",
        },
      };

      await expect(aiChatUseCase.correctText(input3)).rejects.toThrow(ChatValidationError);

      // ドキュメント内容が10000文字を超える
      const input4 = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: [],
          documentContent: "a".repeat(10001),
        },
      };

      await expect(aiChatUseCase.correctText(input4)).rejects.toThrow(ChatValidationError);
    });

    test("メッセージ補正サービス失敗時にエラーになる", async () => {
      // メッセージ補正ポートを失敗するように設定
      mockTextCorrectionPort.setShouldFail(true);

      const input = {
        userId: "test-user-id",
        message: "テストメッセージ",
        context: {
          lastMessages: [],
          documentContent: "",
        },
      };

      await expect(aiChatUseCase.correctText(input)).rejects.toThrow(MessageCorrectionError);
    });

    test("getPageContent でページ内容を取得できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("ページ内容取得テストユーザー");

      // ページ内容取得
      const getPageContentInput = {
        userId,
        sessionId,
      };

      const pageContent = await aiChatUseCase.getPageContent(getPageContentInput);

      expect(pageContent.title).toBe("テストドキュメント");
      expect(pageContent.markdownContent).toBe(
        "# Sample Content\n\nThis is a sample markdown content.",
      );
    });

    test("getMessagesBySessionId でセッションのメッセージ一覧を取得できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("メッセージ一覧テストユーザー");

      // 複数メッセージ送信
      await aiChatUseCase.sendMessage({
        sessionId,
        userId,
        humanMessage: "最初のメッセージ",
      });

      await aiChatUseCase.sendMessage({
        sessionId,
        userId,
        humanMessage: "2番目のメッセージ",
      });

      // メッセージ一覧取得
      const messages = await aiChatUseCase.getMessagesBySessionId({ sessionId, userId });

      expect(messages).toHaveLength(4); // 人間×2 + AI×2
      expect(messages[0].sender).toBe("HUMAN");
      expect(messages[0].content).toBe("最初のメッセージ");
      expect(messages[1].sender).toBe("AI");
      expect(messages[1].content).toBe("Mock AI response\nMock AI display response");
      expect(messages[2].sender).toBe("HUMAN");
      expect(messages[2].content).toBe("2番目のメッセージ");
      expect(messages[3].sender).toBe("AI");
      expect(messages[3].content).toBe("Mock AI response\nMock AI display response");
    });

    test("getChatSummary でチャット概要を取得できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("チャット概要テストユーザー");

      mockAIChatPort.setChatSummary("カスタムチャット概要");

      const summary = await aiChatUseCase.getChatSummary({
        sessionId,
        userId,
      });

      expect(summary).toBe("カスタムチャット概要");
    });

    test("空のsessionIdでgetChatSummaryするとエラーになる", async () => {
      await expect(
        aiChatUseCase.getChatSummary({ sessionId: "", userId: "test-user-id" }),
      ).rejects.toThrow(ChatValidationError);
    });

    test("prepareChatSession でチャット準備を指示できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("チャット準備テストユーザー");

      await aiChatUseCase.prepareChatSession({
        sessionId,
        userId,
      });

      // 準備状況を確認
      const isReady = await aiChatUseCase.checkChatPreparationStatus({
        sessionId,
        userId,
      });
      expect(isReady).toBe(true);
    });

    test("空のsessionIdでprepareChatSessionするとエラーになる", async () => {
      await expect(
        aiChatUseCase.prepareChatSession({ sessionId: "", userId: "test-user-id" }),
      ).rejects.toThrow(ChatValidationError);
    });

    test("checkChatPreparationStatus で準備状況を確認できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("チャット準備確認テストユーザー");

      mockAIChatPort.setChatPrepared(false);

      let isReady = await aiChatUseCase.checkChatPreparationStatus({
        sessionId,
        userId,
      });
      expect(isReady).toBe(false);

      mockAIChatPort.setChatPrepared(true);
      isReady = await aiChatUseCase.checkChatPreparationStatus({
        sessionId,
        userId,
      });
      expect(isReady).toBe(true);
    });

    test("空のsessionIdでcheckChatPreparationStatusするとエラーになる", async () => {
      await expect(
        aiChatUseCase.checkChatPreparationStatus({ sessionId: "", userId: "test-user-id" }),
      ).rejects.toThrow(ChatValidationError);
    });

    test("checkDialoguePlannerChatReady でdialogue plannerの準備状況を確認できる", async () => {
      const { userId, sessionId } = await setupFullTestContext(
        "dialogue planner準備確認テストユーザー",
      );

      mockAIChatPort.setChatPrepared(false);

      let isReady = await aiChatUseCase.checkDialoguePlannerChatReady({
        sessionId,
        userId,
      });
      expect(isReady).toBe(false);

      mockAIChatPort.setChatPrepared(true);
      isReady = await aiChatUseCase.checkDialoguePlannerChatReady({
        sessionId,
        userId,
      });
      expect(isReady).toBe(true);
    });

    test("空のsessionIdでcheckDialoguePlannerChatReadyするとエラーになる", async () => {
      await expect(
        aiChatUseCase.checkDialoguePlannerChatReady({ sessionId: "", userId: "test-user-id" }),
      ).rejects.toThrow(ChatValidationError);
    });

    test("selectPage でページを選択できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("ページ選択テストユーザー");

      // ページ選択
      const selectPageInput = {
        userId,
        sessionId,
        pageNumber: 2,
      };

      await aiChatUseCase.selectPage(selectPageInput);

      // モックでページが選択されたことを確認
      expect(mockAIChatPort.getSelectedPage()).toEqual(2);
    });

    test("存在しない対話セッションでページ選択するとエラーになる", async () => {
      const userId = await createTestUser("エラーテストユーザー");

      // 存在しない対話セッションIDでページ選択
      const selectPageInput = {
        userId,
        sessionId: "non-existent-session-id",
        pageNumber: 1,
      };

      await expect(aiChatUseCase.selectPage(selectPageInput)).rejects.toThrow(
        ChatSessionNotFoundError,
      );
    });

    test("無効なページ番号でページ選択するとエラーになる", async () => {
      const { userId, sessionId } = await setupFullTestContext("バリデーションテストユーザー");

      // 無効なページ番号（0以下）
      const selectPageInput = {
        userId,
        sessionId,
        pageNumber: 0,
      };

      await expect(aiChatUseCase.selectPage(selectPageInput)).rejects.toThrow(ChatValidationError);
    });

    test("getSelectablePages で選択可能ページ一覧を取得できる", async () => {
      const { userId, sessionId } = await setupFullTestContext("選択可能ページ一覧テストユーザー");

      // 選択可能ページ一覧取得
      const getSelectablePagesInput = {
        userId,
        sessionId,
      };

      const selectablePages = await aiChatUseCase.getSelectablePages(getSelectablePagesInput);

      expect(selectablePages.title).toBeDefined();
      expect(selectablePages.pages).toHaveLength(3);
      expect(selectablePages.pages[0]).toEqual({
        pageNumber: 1,
        pagePreview: "https://example.com/page1.jpg",
      });
      expect(selectablePages.pages[1]).toEqual({
        pageNumber: 2,
        pagePreview: "https://example.com/page2.jpg",
      });
      expect(selectablePages.pages[2]).toEqual({
        pageNumber: 3,
        pagePreview: "https://example.com/page3.jpg",
      });
    });

    test("分析未完了のドキュメントでメッセージ送信するとエラーになる", async () => {
      const userId = await createTestUser("未完了テストユーザー");

      // ドキュメントをアップロードするが分析完了にしない
      const uploadInput = {
        ownerId: userId,
        tempLocalFilePath: testFilePath,
        title: "未完了ドキュメント",
      };
      const documentId = await documentUploadUseCase.uploadDocument(uploadInput);
      const sessionId = await createChatSession(userId, documentId);

      // メッセージ送信
      const messageInput = {
        sessionId,
        userId,
        humanMessage: "テストメッセージ",
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow(
        "Document analysis is not completed",
      );
    });

    test("不完全なユーザープロファイルでメッセージ送信するとエラーになる", async () => {
      // nameまたはdepartmentが不足したユーザーを作成
      const userId = await userUseCase.upsertUser({
        id: "incomplete-user-test",
        roles: ["expert"],
        // name, departmentを意図的に省略
      });

      const documentId = await createAndCompleteDocument(userId);
      const sessionId = await createChatSession(userId, documentId);

      const messageInput = {
        sessionId,
        userId,
        humanMessage: "テストメッセージ",
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow(
        "User profile is incomplete",
      );
    });

    test("AIモジュール応答失敗時にエラーになる", async () => {
      const { userId, sessionId } = await setupFullTestContext("AI失敗テストユーザー");

      // AIモジュールを失敗するように設定
      mockAIChatPort.setShouldFail(true);

      const messageInput = {
        sessionId,
        userId,
        humanMessage: "テストメッセージ",
      };

      await expect(aiChatUseCase.sendMessage(messageInput)).rejects.toThrow();
    });
  });
});
