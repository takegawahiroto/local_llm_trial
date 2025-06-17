import { eq } from "drizzle-orm";
import type { InferSelectModel } from "drizzle-orm";

import type { DrizzlePgTransaction } from "@core/shared/transaction/drizzle-pg";
import type { TransactionManager } from "@core/shared";
import { UserId } from "@core/user";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
} from "../../domain/document-model";
import type { DocumentRepository } from "../../domain/repository";
import { documents } from "./schema";

type DocumentRow = InferSelectModel<typeof documents>;

/**
 * Drizzle implementation of DocumentRepository
 */
export class DrizzleDocumentRepository implements DocumentRepository {
  constructor(private readonly transactionManager: TransactionManager<DrizzlePgTransaction>) {}

  async save(document: DocumentModel): Promise<void> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

      await transaction
        .insert(documents)
        .values({
          id: document.id as string,
          ownerId: document.ownerId,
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
            // analyzedAtは削除（DBレベルのupdated_atを使用）
          },
        });
    } catch (error) {
      throw new Error("Failed to save document", { cause: error });
    }
  }

  async findById(documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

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

  async findByOwnerId(ownerId: UserId): Promise<DocumentModel[]> {
    try {
      const transaction = this.transactionManager.getCurrentTx();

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

  async delete(documentId: DocumentId): Promise<void> {
    try {
      const transaction = this.transactionManager.getCurrentTx();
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
        mimeType: row.mimeType as "application/pdf",
        analysisResult,
        // uploadedAt/analyzedAtはDocumentModelから削除済み
      });
    } catch (error) {
      throw new Error("Failed to map database row to document model", { cause: error });
    }
  }
}
