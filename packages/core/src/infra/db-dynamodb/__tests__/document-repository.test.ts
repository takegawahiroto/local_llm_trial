import type { TransactionManager } from "@repo/shared";
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import { createDynamoDBTransactionManager, createRepositories } from "../../../deps.js";
import { DocumentId, DocumentModel } from "../../../domain/document/index.js";
import { UserId } from "../../../domain/user/index.js";
import { createTestDynamoDBClient, setupTestDynamoDBTables } from "./dynamodb-test-setup.js";

describe("DynamoDB.Document", () => {
  let repositories: Awaited<ReturnType<typeof createRepositories>>;
  let documentRepo: Awaited<ReturnType<typeof createRepositories>>["documentRepository"];
  let txManager: TransactionManager;

  beforeEach(async () => {
    const docClient = await createTestDynamoDBClient();
    const { tableNames, deleteTables } = await setupTestDynamoDBTables(docClient);
    onTestFinished(deleteTables);

    const { transactionAdapter, transactionManager } =
      await createDynamoDBTransactionManager(docClient);
    txManager = transactionManager;

    repositories = await createRepositories(transactionAdapter, tableNames);
    documentRepo = repositories.documentRepository;
  });

  afterEach(() => {
    // クリーンアップ処理が必要ならここに追加
  });

  describe("DynamoDBDocumentRepository", () => {
    test("save でドキュメントを保存できる", async () => {
      const document = DocumentModel.fromObject({
        id: "test-doc-1",
        ownerId: UserId.fromString("owner-1"),
        filename: "test.pdf",
        filePath: "/path/to/test.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, document);
      });

      // 保存されたドキュメントを取得して確認
      const savedDocument = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("test-doc-1"));
      });

      expect(savedDocument).toEqual(document);
    });

    test("findById で存在するドキュメントを取得できる", async () => {
      const document = DocumentModel.fromObject({
        id: "test-doc-2",
        ownerId: UserId.fromString("owner-2"),
        filename: "document.pdf",
        filePath: "/files/document.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      });

      // ドキュメントを保存
      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, document);
      });

      // ドキュメントを取得
      const retrievedDocument = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("test-doc-2"));
      });

      expect(retrievedDocument).toEqual(document);
    });

    test("findById で存在しないドキュメントを取得するとnullが返される", async () => {
      const result = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("non-existent-doc"));
      });

      expect(result).toBeNull();
    });

    test("findByOwnerId で所有者のドキュメント一覧を取得できる", async () => {
      const owner1 = UserId.fromString("owner-1");
      const owner2 = UserId.fromString("owner-2");

      const doc1 = DocumentModel.fromObject({
        id: "doc-1",
        ownerId: owner1,
        filename: "doc1.pdf",
        filePath: "/files/doc1.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      const doc2 = DocumentModel.fromObject({
        id: "doc-2",
        ownerId: owner1,
        filename: "doc2.pdf",
        filePath: "/files/doc2.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      });

      const doc3 = DocumentModel.fromObject({
        id: "doc-3",
        ownerId: owner2,
        filename: "doc3.pdf",
        filePath: "/files/doc3.pdf",
        fileSize: 3072,
        mimeType: "application/pdf",
      });

      // 複数ドキュメントを保存
      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, doc1);
        await documentRepo.save(tx, doc2);
        await documentRepo.save(tx, doc3);
      });

      // owner1のドキュメント一覧を取得
      const owner1Docs = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findByOwnerId(tx, owner1);
      });

      expect(owner1Docs).toHaveLength(2);
      expect(owner1Docs.map((doc) => doc.id as string)).toContain("doc-1");
      expect(owner1Docs.map((doc) => doc.id as string)).toContain("doc-2");
    });

    test("delete でドキュメントを削除できる", async () => {
      const document = DocumentModel.fromObject({
        id: "delete-test-doc",
        ownerId: UserId.fromString("owner-delete"),
        filename: "delete.pdf",
        filePath: "/files/delete.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      // ドキュメントを保存
      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, document);
      });

      // 保存確認
      const savedDocument = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("delete-test-doc"));
      });
      expect(savedDocument).not.toBeNull();

      // ドキュメントを削除
      await txManager.executeInTx(async (tx) => {
        await documentRepo.delete(tx, DocumentId.fromString("delete-test-doc"));
      });

      // 削除確認
      const deletedDocument = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("delete-test-doc"));
      });
      expect(deletedDocument).toBeNull();
    });

    test("analysisResult付きでドキュメントを保存・取得できる", async () => {
      const analysisResult = {
        status: "COMPLETED" as const,
        outputPath: "/output/analyzed.json",
        summary: "テストドキュメント",
        title: "テストドキュメントタイトル",
        imageBasePath: "test/images/",
      };

      const document = DocumentModel.fromObject({
        id: "analyzed-doc",
        ownerId: UserId.fromString("owner-analysis"),
        filename: "analyzed.pdf",
        filePath: "/files/analyzed.pdf",
        fileSize: 4096,
        mimeType: "application/pdf",
        analysisResult,
      });

      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, document);
      });

      const retrievedDocument = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("analyzed-doc"));
      });

      expect(retrievedDocument).toEqual(document);
      expect(retrievedDocument?.analysisResult).toEqual(analysisResult);
    });

    test("複数の操作をトランザクション内で実行できる", async () => {
      const doc1 = DocumentModel.fromObject({
        id: "tx-doc-1",
        ownerId: UserId.fromString("tx-owner"),
        filename: "tx1.pdf",
        filePath: "/files/tx1.pdf",
        fileSize: 1024,
        mimeType: "application/pdf",
      });

      const doc2 = DocumentModel.fromObject({
        id: "tx-doc-2",
        ownerId: UserId.fromString("tx-owner"),
        filename: "tx2.pdf",
        filePath: "/files/tx2.pdf",
        fileSize: 2048,
        mimeType: "application/pdf",
      });

      // 複数の操作を1つのトランザクションで実行
      await txManager.executeInTx(async (tx) => {
        await documentRepo.save(tx, doc1);
        await documentRepo.save(tx, doc2);
      });

      // 両方のドキュメントが保存されていることを確認
      const savedDoc1 = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("tx-doc-1"));
      });

      const savedDoc2 = await txManager.executeInTx(async (tx) => {
        return await documentRepo.findById(tx, DocumentId.fromString("tx-doc-2"));
      });

      expect(savedDoc1).toEqual(doc1);
      expect(savedDoc2).toEqual(doc2);
    });
  });
});
