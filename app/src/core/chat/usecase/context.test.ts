import { beforeEach, describe, expect, test } from "vitest";

import { DIContainer } from "@core/shared";
import { createTempDir, createTestFile, setupPgLiteDb, runInTransaction } from "@core/test-shared";
import { registerUserContext, userUseCaseProvider, type UserUseCase } from "@core/user";
import {
  registerDocumentContext,
  documentUploadUseCaseProvider,
  LocalDocumentStorage,
  type UploadDocumentInput,
  type DocumentUploadUseCase,
} from "@core/document";

import {
  ChatSessionNotFoundError,
  ChatValidationError,
  AIModuleCommunicationError,
  registerChatContextUseCase,
  registerChatSessionUseCase,
  chatSessionUseCaseProvider,
  chatContextUseCaseProvider,
  type ChatSessionUseCase,
  type ChatContextUseCase,
  type ContextManagementPort,
  type SelectablePageInfo,
  type SelectPageInput,
  type GetSelectablePagesInput,
  type CreateChatSessionInput,
} from "..";

// モックコンテキスト管理ポート
class MockContextManagementPort implements ContextManagementPort {
  private shouldFail = false;
  private selectedPages: number[] = [];
  private chatSummary = "テストチャット概要";
  private chatPrepared = false;

  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async selectPages(
    userId: string,
    sessionId: string,
    documentId: string,
    pageNumbers: number[],
  ): Promise<void> {
    if (this.shouldFail) {
      throw new Error("Failed to select pages");
    }
    this.selectedPages = pageNumbers;
  }

  async getSelectablePages(
    userId: string,
    sessionId: string,
    documentId: string,
  ): Promise<SelectablePageInfo[]> {
    if (this.shouldFail) {
      throw new Error("Failed to get selectable pages");
    }
    return [
      { pageNumber: 1, pagePreview: "https://example.com/page1.jpg" },
      { pageNumber: 2, pagePreview: "https://example.com/page2.jpg" },
      { pageNumber: 3, pagePreview: "https://example.com/page3.jpg" },
    ];
  }

  async getChatSummary(sessionId: string): Promise<string> {
    if (this.shouldFail) {
      throw new Error("Failed to get chat summary");
    }
    return this.chatSummary;
  }

  async prepareChatSession(sessionId: string): Promise<void> {
    if (this.shouldFail) {
      throw new Error("Failed to prepare chat session");
    }
    this.chatPrepared = true;
  }

  async checkChatPreparationStatus(sessionId: string): Promise<boolean> {
    if (this.shouldFail) {
      throw new Error("Failed to check chat preparation status");
    }
    return this.chatPrepared;
  }

  getSelectedPages(): number[] {
    return this.selectedPages;
  }

  setChatSummary(summary: string) {
    this.chatSummary = summary;
  }

  setChatPrepared(prepared: boolean) {
    this.chatPrepared = prepared;
  }
}

describe("Chat.ContextUseCase", () => {
  let mockContextManagementPort: MockContextManagementPort;

  let userUseCase: UserUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let chatSessionUseCase: ChatSessionUseCase;
  let chatContextUseCase: ChatContextUseCase;
  let container: DIContainer;

  let testFilePath: string;

  beforeEach(async () => {
    container = new DIContainer();
    mockContextManagementPort = new MockContextManagementPort();
    const tempDir = createTempDir();
    await setupPgLiteDb(container);

    registerUserContext(container, { db: { type: "drizzlePg" } });
    registerDocumentContext(container, {
      db: { type: "drizzlePg" },
      storage: new LocalDocumentStorage(tempDir),
      analysisQueue: {
        enqueue: async () => {},
      },
    });
    registerChatSessionUseCase(container, {
      db: { type: "drizzlePg" },
    });
    registerChatContextUseCase(container, {
      db: { type: "drizzlePg" },
      contextManagementPort: mockContextManagementPort,
    });

    userUseCase = await container.resolve(userUseCaseProvider);
    documentUploadUseCase = await container.resolve(documentUploadUseCaseProvider);
    chatSessionUseCase = await container.resolve(chatSessionUseCaseProvider);
    chatContextUseCase = await container.resolve(chatContextUseCaseProvider);

    testFilePath = await createTestFile("sample.pdf");
  });

  describe("ChatContextUseCase", () => {
    test("selectPage でページを選択できる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "ページ選択テストユーザー",
          roles: ["expert"],
        });

        // テスト用ファイルを作成
        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // ページ選択
        const selectPageInput: SelectPageInput = {
          userId,
          sessionId,
          pageNumber: 2,
        };

        await chatContextUseCase.selectPage(selectPageInput);

        // モックでページが選択されたことを確認
        expect(mockContextManagementPort.getSelectedPages()).toEqual([2]);
      });
    });

    test("存在しない対話セッションでページ選択するとエラーになる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "エラーテストユーザー",
          roles: ["expert"],
        });

        // 存在しない対話セッションIDでページ選択
        const selectPageInput: SelectPageInput = {
          userId,
          sessionId: "non-existent-session-id",
          pageNumber: 1,
        };

        await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
          ChatSessionNotFoundError,
        );
      });
    });

    test("無効なページ番号でページ選択するとエラーになる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "バリデーションテストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // 無効なページ番号（0以下）
        const selectPageInput: SelectPageInput = {
          userId,
          sessionId,
          pageNumber: 0,
        };

        await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
          ChatValidationError,
        );
      });
    });

    test("AIモジュール通信失敗時にページ選択でエラーになる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "AI通信エラーテストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // コンテキスト管理ポートを失敗するように設定
        mockContextManagementPort.setShouldFail(true);

        const selectPageInput: SelectPageInput = {
          userId,
          sessionId,
          pageNumber: 1,
        };

        await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
          AIModuleCommunicationError,
        );
      });
    });

    test("getSelectablePages で選択可能ページ一覧を取得できる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "選択可能ページ一覧テストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // 選択可能ページ一覧取得
        const getSelectablePagesInput: GetSelectablePagesInput = {
          userId,
          sessionId,
        };

        const selectablePages =
          await chatContextUseCase.getSelectablePages(getSelectablePagesInput);

        expect(selectablePages).toHaveLength(3);
        expect(selectablePages[0]).toEqual({
          pageNumber: 1,
          pagePreview: "https://example.com/page1.jpg",
        });
        expect(selectablePages[1]).toEqual({
          pageNumber: 2,
          pagePreview: "https://example.com/page2.jpg",
        });
        expect(selectablePages[2]).toEqual({
          pageNumber: 3,
          pagePreview: "https://example.com/page3.jpg",
        });
      });
    });

    test("AIモジュール通信失敗時に選択可能ページ一覧取得でエラーになる", async () => {
      await runInTransaction(container, async () => {
        // 準備
        const userId = await userUseCase.createUser({
          name: "AI通信エラーテストユーザー",
          roles: ["expert"],
        });

        const uploadInput: UploadDocumentInput = {
          ownerId: userId,
          tempLocalFilePath: testFilePath,
        };

        const documentId = await documentUploadUseCase.uploadDocument(uploadInput);

        // 対話セッション作成
        const sessionInput: CreateChatSessionInput = {
          userId,
          documentId,
        };

        const sessionId = await chatSessionUseCase.createChatSession(sessionInput);

        // コンテキスト管理ポートを失敗するように設定
        mockContextManagementPort.setShouldFail(true);

        const getSelectablePagesInput: GetSelectablePagesInput = {
          userId,
          sessionId,
        };

        await expect(
          chatContextUseCase.getSelectablePages(getSelectablePagesInput),
        ).rejects.toThrow(AIModuleCommunicationError);
      });
    });

    test("getChatSummary でチャット概要を取得できる", async () => {
      const sessionId = "test-session-id";
      mockContextManagementPort.setChatSummary("カスタムチャット概要");

      const summary = await chatContextUseCase.getChatSummary(sessionId);

      expect(summary).toBe("カスタムチャット概要");
    });

    test("空のsessionIdでgetChatSummaryするとエラーになる", async () => {
      await expect(chatContextUseCase.getChatSummary("")).rejects.toThrow(ChatValidationError);
    });

    test("AIモジュール通信失敗時にgetChatSummaryでエラーになる", async () => {
      mockContextManagementPort.setShouldFail(true);

      await expect(chatContextUseCase.getChatSummary("test-session-id")).rejects.toThrow(
        AIModuleCommunicationError,
      );
    });

    test("prepareChatSession でチャット準備を指示できる", async () => {
      const sessionId = "test-session-id";

      await chatContextUseCase.prepareChatSession(sessionId);

      // 準備状況を確認
      const isReady = await chatContextUseCase.checkChatPreparationStatus(sessionId);
      expect(isReady).toBe(true);
    });

    test("空のsessionIdでprepareChatSessionするとエラーになる", async () => {
      await expect(chatContextUseCase.prepareChatSession("")).rejects.toThrow(ChatValidationError);
    });

    test("AIモジュール通信失敗時にprepareChatSessionでエラーになる", async () => {
      mockContextManagementPort.setShouldFail(true);

      await expect(chatContextUseCase.prepareChatSession("test-session-id")).rejects.toThrow(
        AIModuleCommunicationError,
      );
    });

    test("checkChatPreparationStatus で準備状況を確認できる", async () => {
      const sessionId = "test-session-id";
      mockContextManagementPort.setChatPrepared(false);

      let isReady = await chatContextUseCase.checkChatPreparationStatus(sessionId);
      expect(isReady).toBe(false);

      mockContextManagementPort.setChatPrepared(true);
      isReady = await chatContextUseCase.checkChatPreparationStatus(sessionId);
      expect(isReady).toBe(true);
    });

    test("空のsessionIdでcheckChatPreparationStatusするとエラーになる", async () => {
      await expect(chatContextUseCase.checkChatPreparationStatus("")).rejects.toThrow(
        ChatValidationError,
      );
    });

    test("AIモジュール通信失敗時にcheckChatPreparationStatusでエラーになる", async () => {
      mockContextManagementPort.setShouldFail(true);

      await expect(
        chatContextUseCase.checkChatPreparationStatus("test-session-id"),
      ).rejects.toThrow(AIModuleCommunicationError);
    });
  });
});
