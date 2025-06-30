import type { DocumentId } from "../../domain/document/index.js";

/**
 * ドキュメント解析キューPort
 */
export interface DocumentAnalysisQueue {
  enqueue(documentId: DocumentId, filePath: string, title: string): Promise<void>;
}
