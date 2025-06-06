// Re-export from split usecase files
export {
  type DocumentUploadUseCase,
  DocumentUploadUseCaseImpl,
  type DocumentUploadUseCaseError,
  type UploadDocumentInput,
  type AnalysisResultUpdate,
  type FileProcessor,
  type DocumentStorage,
  type DocumentAnalysisQueue,
} from "./document-upload-usecase";

export {
  type DocumentManagementUseCase,
  DocumentManagementUseCaseImpl,
  type DocumentManagementUseCaseError,
  type DocumentDetail,
  type DocumentSummary,
} from "./document-management-usecase";

import type { DocumentId } from "../domain/document-model";
import type { UserId } from "@api/user/domain/model";
import type { TopicId } from "../domain/topic-model";
import type {
  DocumentUploadUseCase,
  UploadDocumentInput,
  AnalysisResultUpdate,
} from "./document-upload-usecase";
import type {
  DocumentManagementUseCase,
  DocumentDetail,
  DocumentSummary,
} from "./document-management-usecase";

/**
 * 解析結果通知インターフェース
 */
export interface AnalysisResultNotifier {
  onAnalysisCompleted: (documentId: DocumentId, outputPath: string) => Promise<void>;
  onAnalysisFailed: (documentId: DocumentId, errorMessage: string) => Promise<void>;
}

/**
 * 統合ドキュメントユースケースインターフェース（後方互換性のため）
 * @deprecated 新しいコードではDocumentUploadUseCaseとDocumentManagementUseCaseを直接使用してください
 */
export interface DocumentUseCase extends DocumentUploadUseCase, DocumentManagementUseCase {}

/**
 * 統合ドキュメントユースケース実装クラス（後方互換性のため）
 * @deprecated 新しいコードではDocumentUploadUseCaseImplとDocumentManagementUseCaseImplを直接使用してください
 */
export class DocumentUseCaseImpl implements DocumentUseCase {
  private readonly uploadUseCase: DocumentUploadUseCase;
  private readonly managementUseCase: DocumentManagementUseCase;

  constructor(
    uploadUseCase: DocumentUploadUseCase,
    managementUseCase: DocumentManagementUseCase,
  ) {
    this.uploadUseCase = uploadUseCase;
    this.managementUseCase = managementUseCase;
  }

  async uploadDocument(input: UploadDocumentInput): Promise<DocumentId> {
    return await this.uploadUseCase.uploadDocument(input);
  }

  async updateAnalysisResult(update: AnalysisResultUpdate): Promise<void> {
    return await this.uploadUseCase.updateAnalysisResult(update);
  }

  async getDocumentById(documentId: DocumentId): Promise<DocumentDetail | null> {
    return await this.managementUseCase.getDocumentById(documentId);
  }

  async listDocumentsByTopic(topicId: TopicId): Promise<DocumentSummary[]> {
    return await this.managementUseCase.listDocumentsByTopic(topicId);
  }

  async listDocumentsByOwner(ownerId: UserId): Promise<DocumentSummary[]> {
    return await this.managementUseCase.listDocumentsByOwner(ownerId);
  }

  async deleteDocumentById(documentId: DocumentId): Promise<void> {
    return await this.managementUseCase.deleteDocumentById(documentId);
  }
}
