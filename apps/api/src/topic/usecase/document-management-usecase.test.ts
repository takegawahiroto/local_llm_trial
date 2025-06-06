import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

import { beforeEach, describe, expect, test, onTestFinished } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { mkdtempSync } from "node:fs";
const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

import {
  DocumentId,
  documentManagementUseCase,
  documentUploadUseCase,
  registerTopicManagementModule,
  topicUseCase,
} from "..";
import type { UploadDocumentInput } from "./document-upload-usecase";

import { DIContainer } from "@api/shared";
import { registerDrizzlePgTransactionManager } from "@api/shared/transaction/drizzle-pg";
import { registerUserManagementModule, userUseCase } from "@api/user";
import { users } from "@api/user/infra/drizzle-pg/schema";

import { documents, topics } from "../infra/drizzle-pg/schema";

describe("Document.ManagementUseCase", () => {
  let container: DIContainer;

  // テスト用の一時ファイルを作成
  const createTestFile = (filePath: string, content?: string) => {
    mkdirSync(dirname(filePath), { recursive: true });

    if (content) {
      writeFileSync(filePath, content);
    } else if (filePath.endsWith(".pdf")) {
      // 簡単なPDFヘッダーでfile-typeの検出を可能にする
      const pdfHeader = Buffer.from([
        0x25,
        0x50,
        0x44,
        0x46,
        0x2d,
        0x31,
        0x2e,
        0x34, // %PDF-1.4
        0x0a,
        0x25,
        0xc4,
        0xe5,
        0xf2,
        0xe5,
        0xeb,
        0xa7,
        0xf3,
        0xa0,
        0xd0,
        0xc4,
        0xc6,
        0x0a,
        // 簡単なPDFコンテンツ
        ...Buffer.from(
          "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj xref 0 4 0000000000 65535 f 0000000010 00000 n 0000000053 00000 n 0000000107 00000 n trailer<</Size 4/Root 1 0 R>>startxref 171 %%EOF",
        ),
      ]);
      writeFileSync(filePath, pdfHeader);
    } else {
      writeFileSync(filePath, "dummy file content");
    }
  };

  beforeEach(async () => {
    const client = new PGlite();
    const tempDir = mkdtempSync("test-");
    onTestFinished(() => {
      client.close();
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // エラーは無視
      }
    });

    const db = drizzle(client);

    // Drizzleスキーマから直接テーブル作成
    const schema = { users, topics, documents };
    const result = await pushSchema(schema, db);
    await result.apply();

    container = new DIContainer();
    registerDrizzlePgTransactionManager(container, db);
    registerUserManagementModule(container, { db: { type: "drizzlePg" } });
    registerTopicManagementModule(container, {
      db: { type: "drizzlePg" },
      analysisQueue: { type: "mock" },
      storage: { type: "local", basePath: tempDir },
    });
  });

  describe("DocumentManagementUseCase", () => {
    test("getDocumentById でアップロードしたドキュメントを取得できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "佐藤花子",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      const testFilePath = "/tmp/sample.pdf";
      createTestFile(testFilePath);

      const input: UploadDocumentInput = {
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: testFilePath,
      };

      const documentId = await documentUploadUseCaseInstance.uploadDocument(input);
      const retrievedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);

      expect(retrievedDocument).not.toBeNull();
      expect(retrievedDocument?.id).toBe(documentId);
      // filename, filePath, fileSizeはFileProcessorとDocumentStorageの実装に依存
      expect(retrievedDocument?.filename).toBeDefined();
      expect(retrievedDocument?.filePath).toBeDefined();
      expect(retrievedDocument?.fileSize).toBeGreaterThan(0);
      expect(retrievedDocument?.mimeType).toBe("application/pdf");
      expect(retrievedDocument?.ownerId).toBe(userId);
      expect(retrievedDocument?.topicId).toBe(topicId);
      expect(retrievedDocument?.analysisResult?.status).toBe("PENDING");
      // uploadedAtフィールドは削除済み（DBレベルのcreated_atを使用）
    });

    test("存在しないドキュメントを取得するとnullが返される", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);

      const nonExistentDocumentId = DocumentId.fromString("non-existent-id");
      const document =
        await documentManagementUseCaseInstance.getDocumentById(nonExistentDocumentId);

      expect(document).toBeNull();
    });

    test("listDocumentsByTopic でトピック別ドキュメント一覧を取得できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "山田一郎",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/doc1.pdf");
      createTestFile("/tmp/doc2.pdf");

      // 複数ドキュメントをアップロード
      const doc1Id = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/doc1.pdf",
      });

      const doc2Id = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/doc2.pdf",
      });

      const documents = await documentManagementUseCaseInstance.listDocumentsByTopic(topicId);

      expect(documents).toHaveLength(2);
      const documentIds = documents.map((d) => d.id);
      expect(documentIds).toContain(doc1Id);
      expect(documentIds).toContain(doc2Id);
    });

    test("listDocumentsByOwner で所有者別ドキュメント一覧を取得できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase);

      // 複数ユーザー作成
      const userUseCaseInstance = await container.resolve(userUseCase);
      const user1Id = await userUseCaseInstance.createUser({
        name: "ユーザー1",
        roles: ["expert"],
      });
      const user2Id = await userUseCaseInstance.createUser({
        name: "ユーザー2",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "共通トピック",
        creatorId: user1Id,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/user1-doc.pdf");
      createTestFile("/tmp/user2-doc.pdf");

      // 各ユーザーでドキュメントをアップロード
      const user1DocId = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user1Id,
        tempLocalFilePath: "/tmp/user1-doc.pdf",
      });

      await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: user2Id,
        tempLocalFilePath: "/tmp/user2-doc.pdf",
      });

      // ユーザー1のドキュメントのみを取得
      const user1Documents = await documentManagementUseCaseInstance.listDocumentsByOwner(user1Id);

      expect(user1Documents).toHaveLength(1);
      expect(user1Documents[0].id).toBe(user1DocId);
      // filenameはFileProcessorの実装に依存
      expect(user1Documents[0].filename).toBeDefined();
      expect(user1Documents[0].ownerId).toBe(user1Id);
    });

    test("deleteDocumentById でドキュメントを削除できる", async () => {
      const documentManagementUseCaseInstance = await container.resolve(documentManagementUseCase);
      const documentUploadUseCaseInstance = await container.resolve(documentUploadUseCase);
      const topicUseCaseInstance = await container.resolve(topicUseCase);

      // 準備
      const userUseCaseInstance = await container.resolve(userUseCase);
      const userId = await userUseCaseInstance.createUser({
        name: "削除テストユーザー",
        roles: ["expert"],
      });

      const topicId = await topicUseCaseInstance.createTopic({
        title: "テストトピック",
        creatorId: userId,
      });

      // テスト用ファイルを作成
      createTestFile("/tmp/test.pdf");

      // ドキュメントアップロード
      const documentId = await documentUploadUseCaseInstance.uploadDocument({
        topicId: topicId,
        ownerId: userId,
        tempLocalFilePath: "/tmp/test.pdf",
      });

      // 作成確認
      const createdDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(createdDocument).not.toBeNull();

      // ドキュメント削除
      await documentManagementUseCaseInstance.deleteDocumentById(documentId);

      // 削除確認
      const deletedDocument = await documentManagementUseCaseInstance.getDocumentById(documentId);
      expect(deletedDocument).toBeNull();
    });
  });
});
