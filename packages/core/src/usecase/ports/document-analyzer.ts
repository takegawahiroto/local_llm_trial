/**
 * ドキュメント解析キューPort
 */
export interface DocumentAnalysisQueue {
  enqueue(documentId: string, filePath: string): Promise<void>;
}
