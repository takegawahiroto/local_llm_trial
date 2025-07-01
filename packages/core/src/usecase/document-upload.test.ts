import { beforeEach, describe, expect, test } from "vitest";
import type { DocumentUploadUseCase } from "./document-upload.js";
import { createTestFile, setupDbAndContainer } from "./test-shared.js";
import type { UserProfileUseCase } from "./user-profile-manage.js";

describe("Document.UploadUseCase", () => {
  let userUseCase: UserProfileUseCase;
  let documentUploadUseCase: DocumentUploadUseCase;
  let testFilePath: string;

  beforeEach(async () => {
    const { tokens, container } = await setupDbAndContainer();

    // Create use cases
    userUseCase = await container.resolve(tokens.userProfileUseCase);
    documentUploadUseCase = await container.resolve(tokens.documentUploadUseCase);
    testFilePath = await createTestFile("sample.pdf");
  });

  describe("DocumentUploadUseCase", () => {
    test("uploadDocument でドキュメントをアップロードできる", async () => {
      // ユーザーを作成
      await userUseCase.upsertUser({
        id: "test-user-id-1",
        name: "田中太郎",
        roles: ["expert"],
      });

      const input = {
        ownerId: "test-user-id-1",
        tempLocalFilePath: testFilePath,
        title: "テストドキュメント",
      };

      const documentId = await documentUploadUseCase.uploadDocument(input);

      expect(documentId).toBeDefined();
      expect(typeof documentId).toBe("string");
    });

    test("ファイルサイズ制限を超過するとエラーになる", async () => {
      // 準備
      await userUseCase.upsertUser({
        id: "test-user-id-2",
        name: "サイズテストユーザー",
        roles: ["expert"],
      });

      // 大きなテストファイルを作成（51MB超え）
      const largeContent = "x".repeat(51 * 1024 * 1024); // 51MB
      const largeTestFilePath = await createTestFile("test.pdf", largeContent);

      const oversizedInput = {
        ownerId: "test-user-id-2",
        tempLocalFilePath: largeTestFilePath,
        title: "サイズ超過テストドキュメント",
      };

      await expect(documentUploadUseCase.uploadDocument(oversizedInput)).rejects.toThrow(
        "File size",
      );
    });

    test("サポートされていないファイル形式だとエラーになる", async () => {
      // 準備
      await userUseCase.upsertUser({
        id: "test-user-id-3",
        name: "形式テストユーザー",
        roles: ["expert"],
      });

      // サポートされていないファイル形式でテストファイルを作成
      const textFilePath = await createTestFile("test.txt", "This is a text file");

      const unsupportedInput = {
        ownerId: "test-user-id-3",
        tempLocalFilePath: textFilePath,
        title: "サポートされていない形式のドキュメント",
      };

      await expect(documentUploadUseCase.uploadDocument(unsupportedInput)).rejects.toThrow(
        "Unsupported file type",
      );
    });
  });
});
