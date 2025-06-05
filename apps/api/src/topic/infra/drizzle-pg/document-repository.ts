import { eq } from "drizzle-orm";
import type { InferSelectModel } from "drizzle-orm";

import type { DrizzlePgTransaction, TransactionAdapter, Tx } from "../../../shared";
import { UserId } from "../../../user/domain/model";
import {
  type DocumentAnalysisResult,
  type DocumentId,
  DocumentModel,
} from "../../domain/document-model";
import { DocumentDomainError } from "../../domain/error";
import type { DocumentRepository } from "../../domain/repository";
import { TopicId } from "../../domain/topic-model";
import { documents } from "./schema";

const ErrCodes = DocumentDomainError.codes;

type DocumentRow = InferSelectModel<typeof documents>;

/**
 * Drizzle implementation of DocumentRepository
 */
export class DrizzleDocumentRepository implements DocumentRepository {
  constructor(private readonly txAdapter: TransactionAdapter<DrizzlePgTransaction>) {}

  async save(tx: Tx, document: DocumentModel): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      await transaction
        .insert(documents)
        .values({
          id: document.id as string,
          ownerId: document.ownerId,
          topicId: document.topicId,
          filename: document.filename,
          filePath: document.filePath,
          fileSize: document.fileSize,
          mimeType: document.mimeType,
          analysisResult: document.analysisResult || null,
          uploadedAt: document.uploadedAt,
          analyzedAt: document.analyzedAt || null,
        })
        .onConflictDoUpdate({
          target: documents.id,
          set: {
            analysisResult: document.analysisResult || null,
            analyzedAt: document.analyzedAt || null,
          },
        });
    } catch (error) {
      throw new DocumentDomainError("Failed to save document", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async findById(tx: Tx, documentId: DocumentId): Promise<DocumentModel | null> {
    try {
      const transaction = this.txAdapter.toNative(tx);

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
      throw new DocumentDomainError("Failed to find document by ID", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  async findByOwnerId(tx: Tx, ownerId: UserId): Promise<DocumentModel[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const results = await transaction
        .select()
        .from(documents)
        .where(eq(documents.ownerId, ownerId as string))
        .orderBy(documents.uploadedAt);

      return results.map((row) => this.mapRowToModel(row));
    } catch (error) {
      throw new DocumentDomainError(
        "Failed to find documents by owner ID",
        ErrCodes.DatabaseError,
        {
          cause: error,
        },
      );
    }
  }

  async findByTopicId(tx: Tx, topicId: TopicId): Promise<DocumentModel[]> {
    try {
      const transaction = this.txAdapter.toNative(tx);

      const results = await transaction
        .select()
        .from(documents)
        .where(eq(documents.topicId, topicId as string))
        .orderBy(documents.uploadedAt);

      return results.map((row) => this.mapRowToModel(row));
    } catch (error) {
      throw new DocumentDomainError(
        "Failed to find documents by topic ID",
        ErrCodes.DatabaseError,
        {
          cause: error,
        },
      );
    }
  }

  async delete(tx: Tx, documentId: DocumentId): Promise<void> {
    try {
      const transaction = this.txAdapter.toNative(tx);
      await transaction.delete(documents).where(eq(documents.id, documentId as string));
    } catch (error) {
      throw new DocumentDomainError("Failed to delete document", ErrCodes.DatabaseError, {
        cause: error,
      });
    }
  }

  private mapRowToModel(row: DocumentRow): DocumentModel {
    try {
      // JSONBカラムはDrizzleが自動的にパース/シリアライズするため、直接使用
      const analysisResult = row.analysisResult as DocumentAnalysisResult | undefined;

      return DocumentModel.fromObject({
        id: row.id,
        ownerId: UserId.fromString(row.ownerId),
        topicId: TopicId.fromString(row.topicId),
        filename: row.filename,
        filePath: row.filePath,
        fileSize: row.fileSize,
        mimeType: row.mimeType as "application/pdf",
        analysisResult,
        uploadedAt: row.uploadedAt,
        analyzedAt: row.analyzedAt || undefined,
      });
    } catch (error) {
      throw new DocumentDomainError(
        "Failed to map database row to document model",
        ErrCodes.DatabaseError,
        {
          cause: error,
        },
      );
    }
  }
}
