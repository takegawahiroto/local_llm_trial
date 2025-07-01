import type { TransactionAdapter, Tx } from "@repo/shared";
import type { DrizzlePgTransaction } from "@repo/shared/infra/drizzle-pg";
import type { InferSelectModel } from "drizzle-orm";
import { eq } from "drizzle-orm";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
  type DocumentRepository,
} from "../../domain/document/index.js";
import { UserId } from "../../domain/user/index.js";

import { documents } from "./schemas.js";

type DocumentRow = InferSelectModel<typeof documents>;

/**
 * Drizzle implementation of DocumentRepository
 */
export class DrizzleDocumentRepository implements DocumentRepository {
  private readonly transactionAdapter: TransactionAdapter<DrizzlePgTransaction>;
  constructor(transactionAdapter: TransactionAdapter<DrizzlePgTransaction>) {
    this.transactionAdapter = transactionAdapter;
  }

  async save(tx: Tx, document: DocumentModel): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      await transaction
        .insert(documents)
        .values({
          id: document.id as string,
          ownerId: document.ownerId,
          title: document.title,
          filename: document.filename,
          filePath: document.filePath,
          fileSize: document.fileSize,
          mimeType: document.mimeType,
          analysisResult: document.analysisResult || null,
          // uploadedAt/analyzedAtはDBレベルのタイムスタンプで自動設定される
        })
        .onConflictDoUpdate({
          target: documents.id,
          set: {
            analysisResult: document.analysisResult || null,
          },
        });
    } catch (error) {
      throw new Error("Failed to save document", { cause: error });
    }
  }

  async findById(tx: Tx, documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const result = await transaction
        .select()
        .from(documents)
        .where(eq(documents.id, documentId as string))
        .limit(1);

      if (result.length === 0) {
        return null;
      }

      const row = result[0];
      return this.mapRowToModel(row);
    } catch (error) {
      throw new Error("Failed to find document by ID", { cause: error });
    }
  }

  async findByOwnerId(tx: Tx, ownerId: UserId): Promise<DocumentModel[]> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);

      const results = await transaction
        .select()
        .from(documents)
        .where(eq(documents.ownerId, ownerId as string))
        .orderBy(documents.uploadedAt);

      return results.map((row) => this.mapRowToModel(row));
    } catch (error) {
      throw new Error("Failed to find documents by owner ID", { cause: error });
    }
  }

  async delete(tx: Tx, documentId: DocumentId): Promise<void> {
    try {
      const transaction = this.transactionAdapter.toNative(tx);
      await transaction.delete(documents).where(eq(documents.id, documentId as string));
    } catch (error) {
      throw new Error("Failed to delete document", { cause: error });
    }
  }

  private mapRowToModel(row: DocumentRow): DocumentModel {
    try {
      // JSONBカラムはDrizzleが自動的にパース/シリアライズするため、直接使用
      const analysisResult = row.analysisResult as DocumentAnalysisResult | undefined;

      return DocumentModel.fromObject({
        id: row.id,
        ownerId: UserId.fromString(row.ownerId),
        filename: row.filename,
        filePath: row.filePath,
        fileSize: row.fileSize,
        title: row.title,
        mimeType: row.mimeType as "application/pdf",
        analysisResult,
        // uploadedAt/analyzedAtはDocumentModelから削除済み
      });
    } catch (error) {
      throw new Error("Failed to map database row to document model", { cause: error });
    }
  }
}
