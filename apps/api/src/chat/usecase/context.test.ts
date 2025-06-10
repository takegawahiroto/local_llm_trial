import { beforeEach, describe, expect, test } from "vitest";

import { DIContainer } from "@api/shared";
import { createTempDir, createTestPdfFile, setupPgLiteDb } from "@api/test-shared";
import { registerUserContext, userUseCaseProvider, type UserUseCase } from "@api/user";
import {
  registerDocumentContext,
  documentUploadUseCaseProvider,
  LocalDocumentStorage,
  type UploadDocumentInput,
  type DocumentUploadUseCase,
} from "@api/document";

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

  getSelectedPages(): number[] {
    return this.selectedPages;
  }
}

describe("Chat.ContextUseCase", () => {
  let mockContextManagementPort: MockContextManagementPort;

  let userUseCase: UserUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let chatSessionUseCase: ChatSessionUseCase;
  let chatContextUseCase: ChatContextUseCase;

  beforeEach(async () => {
    const container = new DIContainer();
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
  });

  describe("ChatContextUseCase", () => {
    test("selectPage でページを選択できる", async () => {
      // 準備

      const userId = await userUseCase.createUser({
        name: "ページ選択テストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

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
        documentId,
        sessionId,
        pageNumber: 2,
      };

      await chatContextUseCase.selectPage(selectPageInput);

      // モックでページが選択されたことを確認
      expect(mockContextManagementPort.getSelectedPages()).toEqual([2]);
    });

    test("存在しない対話セッションでページ選択するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "エラーテストユーザー",
        roles: ["expert"],
      });

      // 存在しない対話セッションIDでページ選択
      const selectPageInput: SelectPageInput = {
        userId,
        documentId: "some-document-id",
        sessionId: "non-existent-session-id",
        pageNumber: 1,
      };

      await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
        ChatSessionNotFoundError,
      );
    });

    test("無効なページ番号でページ選択するとエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "バリデーションテストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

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
        documentId,
        sessionId,
        pageNumber: 0,
      };

      await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
        ChatValidationError,
      );
    });

    test("AIモジュール通信失敗時にページ選択でエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "AI通信エラーテストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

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
        documentId,
        sessionId,
        pageNumber: 1,
      };

      await expect(chatContextUseCase.selectPage(selectPageInput)).rejects.toThrow(
        AIModuleCommunicationError,
      );
    });

    test("getSelectablePages で選択可能ページ一覧を取得できる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "選択可能ページ一覧テストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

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
        documentId,
        sessionId,
      };

      const selectablePages = await chatContextUseCase.getSelectablePages(getSelectablePagesInput);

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

    test("AIモジュール通信失敗時に選択可能ページ一覧取得でエラーになる", async () => {
      // 準備
      const userId = await userUseCase.createUser({
        name: "AI通信エラーテストユーザー",
        roles: ["expert"],
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestPdfFile(testFilePath);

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
        documentId,
        sessionId,
      };

      await expect(chatContextUseCase.getSelectablePages(getSelectablePagesInput)).rejects.toThrow(
        AIModuleCommunicationError,
      );
    });
  });
});
