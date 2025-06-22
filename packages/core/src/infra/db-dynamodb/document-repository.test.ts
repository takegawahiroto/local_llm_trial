import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { DocumentId, DocumentModel } from "../../domain/document";
import { UserId } from "../../domain/user";
import { DynamoDBDocumentRepository } from "./document-repository";
import { createTestDynamoDBClient, getTestTableName, TestTransactionAdapter } from "./test-config";

describe("DynamoDB.Document", () => {
  let documentRepository: DynamoDBDocumentRepository;
  let txAdapter: TestTransactionAdapter;
  const tableName = getTestTableName("documents");

  beforeEach(async () => {
    // LocalStack DynamoDBクライアントを作成
    const client = createTestDynamoDBClient();
    txAdapter = new TestTransactionAdapter(client);
    documentRepository = new DynamoDBDocumentRepository(txAdapter, tableName);

    // テーブルをクリア（テスト間のデータ分離）
    try {
      const { ScanCommand, BatchWriteCommand } = await import("@aws-sdk/lib-dynamodb");

      const response = await client.send(
        new ScanCommand({
          TableName: tableName,
        }),
      );

      if (response.Items && response.Items.length > 0) {
        const deleteRequests = response.Items.map((item) => ({
          DeleteRequest: {
            Key: {
              ownerId: item.ownerId,
              SK: item.SK,
            },
          },
        }));

        // 25件ずつバッチ削除
        for (let i = 0; i < deleteRequests.length; i += 25) {
          const batch = deleteRequests.slice(i, i + 25);
          await client.send(
            new BatchWriteCommand({
              RequestItems: {
                [tableName]: batch,
              },
            }),
          );
        }
      }
    } catch (error) {
      console.warn("テーブルクリアに失敗しました:", error);
    }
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

      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await documentRepository.save(handle, document);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 保存されたドキュメントを取得して確認
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const savedDocument = await documentRepository.findById(
        getHandle,
        DocumentId.fromString("test-doc-1"),
      );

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await documentRepository.save(saveHandle, document);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // ドキュメントを取得
      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const retrievedDocument = await documentRepository.findById(
        getHandle,
        DocumentId.fromString("test-doc-2"),
      );

      expect(retrievedDocument).toEqual(document);
    });

    test("findById で存在しないドキュメントを取得するとnullが返される", async () => {
      const tx = txAdapter.begin();
      const handle = txAdapter.toHandle(tx);
      const result = await documentRepository.findById(
        handle,
        DocumentId.fromString("non-existent-doc"),
      );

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await documentRepository.save(saveHandle, doc1);
        await documentRepository.save(saveHandle, doc2);
        await documentRepository.save(saveHandle, doc3);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // owner1のドキュメント一覧を取得
      const listTx = txAdapter.begin();
      const listHandle = txAdapter.toHandle(listTx);
      const owner1Docs = await documentRepository.findByOwnerId(listHandle, owner1);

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
      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await documentRepository.save(saveHandle, document);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      // 保存確認
      const checkTx = txAdapter.begin();
      const checkHandle = txAdapter.toHandle(checkTx);
      const savedDocument = await documentRepository.findById(
        checkHandle,
        DocumentId.fromString("delete-test-doc"),
      );
      expect(savedDocument).not.toBeNull();

      // ドキュメントを削除
      const deleteTx = txAdapter.begin();
      try {
        const deleteHandle = txAdapter.toHandle(deleteTx);
        await documentRepository.delete(deleteHandle, DocumentId.fromString("delete-test-doc"));
        await deleteTx.commit();
      } catch (error) {
        await deleteTx.rollback();
        throw error;
      }

      // 削除確認
      const verifyTx = txAdapter.begin();
      const verifyHandle = txAdapter.toHandle(verifyTx);
      const deletedDocument = await documentRepository.findById(
        verifyHandle,
        DocumentId.fromString("delete-test-doc"),
      );
      expect(deletedDocument).toBeNull();
    });

    test("analysisResult付きでドキュメントを保存・取得できる", async () => {
      const analysisResult = {
        status: "COMPLETED" as const,
        outputPath: "/output/analyzed.json",
        summary: "テストドキュメント",
        title: "テストドキュメントタイトル",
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

      const saveTx = txAdapter.begin();
      try {
        const saveHandle = txAdapter.toHandle(saveTx);
        await documentRepository.save(saveHandle, document);
        await saveTx.commit();
      } catch (error) {
        await saveTx.rollback();
        throw error;
      }

      const getTx = txAdapter.begin();
      const getHandle = txAdapter.toHandle(getTx);
      const retrievedDocument = await documentRepository.findById(
        getHandle,
        DocumentId.fromString("analyzed-doc"),
      );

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
      const tx = txAdapter.begin();
      try {
        const handle = txAdapter.toHandle(tx);
        await documentRepository.save(handle, doc1);
        await documentRepository.save(handle, doc2);
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }

      // 両方のドキュメントが保存されていることを確認
      const getTx1 = txAdapter.begin();
      const getHandle1 = txAdapter.toHandle(getTx1);
      const savedDoc1 = await documentRepository.findById(
        getHandle1,
        DocumentId.fromString("tx-doc-1"),
      );

      const getTx2 = txAdapter.begin();
      const getHandle2 = txAdapter.toHandle(getTx2);
      const savedDoc2 = await documentRepository.findById(
        getHandle2,
        DocumentId.fromString("tx-doc-2"),
      );

      expect(savedDoc1).toEqual(doc1);
      expect(savedDoc2).toEqual(doc2);
    });
  });
});
