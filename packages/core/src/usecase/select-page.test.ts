import { beforeEach, describe, expect, it, vi } from "vitest";
import { PageNumber } from "../domain/chat/model.js";
import {
  GetSelectablePagesInputSchema,
  getSelectablePages,
  SelectPageInputSchema,
  selectPage,
} from "./select-page.js";
import {
  createMockAIModulePort,
  createMockChatSessionRepository,
  createMockDocumentRepository,
  createMockTransactionManager,
  createMockUserRepository,
  expectRepositoryError,
  testDocument,
  testDocumentDataForAI,
  testSession,
  testUser,
  testUserDataForAI,
} from "./utils-test.js";

describe("select-page usecase", () => {
  const deps = {
    transactionManager: createMockTransactionManager(),
    aiModulePort: createMockAIModulePort(),
    chatSessionRepository: createMockChatSessionRepository(),
    userRepository: createMockUserRepository(),
    documentRepository: createMockDocumentRepository(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    deps.transactionManager.executeInTx.mockImplementation((callback) => callback({}));
  });

  describe("selectPage", () => {
    it("正常にページを選択できる", async () => {
      deps.chatSessionRepository.findByUserIdAndDocumentId.mockResolvedValue([]);
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);

      await selectPage({
        input: {
          documentId: testSession.documentId,
          userId: testUser.id,
          pageNumber: 1,
        },
        ...deps,
      });

      expect(deps.chatSessionRepository.findByUserIdAndDocumentId).toHaveBeenCalledWith(
        {},
        testUser.id,
        testDocument.id,
      );
      expect(deps.userRepository.getUserById).toHaveBeenCalledWith({}, testUser.id);
      expect(deps.documentRepository.findById).toHaveBeenCalledWith({}, testDocument.id);
      expect(deps.aiModulePort.selectPage).toHaveBeenCalledWith(
        expect.any(String),
        testUserDataForAI,
        testDocumentDataForAI,
        1,
      );
    });

    it("権限エラー - userIdが異なる場合", async () => {
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);

      await expect(
        selectPage({
          input: {
            documentId: testSession.documentId,
            userId: "different-user",
            pageNumber: 1,
          },
          ...deps,
        }),
      ).rejects.toThrow("Document doc-123 does not belong to user different-user");
    });

    it("無効なPageNumberでエラーを投げる", async () => {
      vi.spyOn(PageNumber, "fromNumber").mockImplementation(() => {
        throw new Error("Invalid page number");
      });

      await expect(
        selectPage({
          input: {
            documentId: testSession.documentId,
            userId: "user-123",
            pageNumber: 999999,
          },
          ...deps,
        }),
      ).rejects.toThrow("Failed to select page");
    });

    it("リポジトリエラーをハンドリングする", async () => {
      deps.transactionManager.executeInTx.mockImplementation(() =>
        Promise.reject(new Error("Repository error")),
      );

      await expect(
        selectPage({
          input: {
            documentId: testSession.documentId,
            userId: "user-123",
            pageNumber: 1,
          },
          ...deps,
        }),
      ).rejects.toThrow("Failed to select page");
    });

    it("AIModulePortでエラーが発生する場合", async () => {
      deps.chatSessionRepository.findByUserIdAndDocumentId.mockResolvedValue([]);
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.selectPage.mockImplementation(() =>
        Promise.reject(new Error("AI Module error")),
      );

      await expect(
        selectPage({
          input: {
            documentId: testSession.documentId,
            userId: "user-123",
            pageNumber: 1,
          },
          ...deps,
        }),
      ).rejects.toThrow("Failed to select page");
    });
  });

  describe("getSelectablePages", () => {
    it("正常に選択可能ページ情報を取得できる", async () => {
      const mockSelectablePages = [
        { pageNumber: 1, summary: "Page 1 summary" },
        { pageNumber: 2, summary: "Page 2 summary" },
      ];

      deps.chatSessionRepository.findByUserIdAndDocumentId.mockResolvedValue([]);
      deps.chatSessionRepository.findById.mockResolvedValue(testSession);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.getSelectablePages.mockResolvedValue(mockSelectablePages);

      const result = await getSelectablePages({
        input: {
          documentId: testSession.documentId,
          userId: "user-123",
        },
        ...deps,
      });

      expect(result).toEqual({
        title: "Test Document",
        pages: mockSelectablePages,
      });
      expect(deps.chatSessionRepository.findByUserIdAndDocumentId).toHaveBeenCalledWith(
        {},
        testUser.id,
        testDocument.id,
      );
      expect(deps.documentRepository.findById).toHaveBeenCalledWith({}, testDocument.id);
      expect(deps.aiModulePort.getSelectablePages).toHaveBeenCalledWith(
        expect.any(String),
        testDocumentDataForAI,
      );
    });

    it("権限エラー - userIdが異なる場合", async () => {
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);

      await expect(
        getSelectablePages({
          input: {
            documentId: testSession.documentId,
            userId: "different-user",
          },
          ...deps,
        }),
      ).rejects.toThrow("Document doc-123 does not belong to user different-user");
    });

    it("リポジトリエラーをハンドリングする", async () => {
      deps.transactionManager.executeInTx.mockImplementation(() =>
        Promise.reject(new Error("Repository error")),
      );

      try {
        await getSelectablePages({
          input: {
            documentId: testSession.documentId,
            userId: "user-123",
          },
          ...deps,
        });
        expect.fail("Expected function to throw");
      } catch (error) {
        expectRepositoryError(error, "Repository error");
      }
    });

    it("AIModulePortでエラーが発生する場合", async () => {
      deps.chatSessionRepository.findByUserIdAndDocumentId.mockResolvedValue([]);
      deps.userRepository.getUserById.mockResolvedValue(testUser);
      deps.documentRepository.findById.mockResolvedValue(testDocument);
      deps.aiModulePort.getSelectablePages.mockImplementation(() =>
        Promise.reject(new Error("AI Module error")),
      );

      await expect(
        getSelectablePages({
          input: {
            documentId: testSession.documentId,
            userId: "user-123",
          },
          ...deps,
        }),
      ).rejects.toThrow("Failed to get selectable pages");
    });
  });

  describe("schemas", () => {
    it("SelectPageInputSchemaで正常な入力をバリデート", () => {
      const validInput = {
        documentId: testSession.documentId,
        userId: "user-123",
        pageNumber: 1,
      };

      const result = SelectPageInputSchema.parse(validInput);
      expect(result).toEqual(validInput);
    });

    it("GetSelectablePagesInputSchemaで正常な入力をバリデート", () => {
      const validInput = {
        documentId: testSession.documentId,
        userId: "user-123",
      };

      const result = GetSelectablePagesInputSchema.parse(validInput);
      expect(result).toEqual(validInput);
    });
  });
});
