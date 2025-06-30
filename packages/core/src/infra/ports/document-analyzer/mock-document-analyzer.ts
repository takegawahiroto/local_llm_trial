import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentUploadUseCase } from "../../../usecase/document-upload.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("MockDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class MockDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private enqueuedJobs: Array<{ documentId: DocumentId; filePath: string }> = [];
  private documentUploadUseCase: DocumentUploadUseCase | null = null;
  private shouldFail = false;
  private processingDelay = 0;

  async enqueue(documentId: DocumentId, filePath: string, title: string): Promise<void> {
    this.enqueuedJobs.push({ documentId, filePath });

    // 自動的に解析結果を更新する場合
    if (this.documentUploadUseCase) {
      setTimeout(async () => {
        try {
          if (this.shouldFail) {
            logger.debug(`Mock analysis will fail for document: ${documentId}`);
            await this.documentUploadUseCase?.updateAnalysisResult({
              documentId: documentId as string,
              status: "FAILED",
              errorMessage: "Mock analysis failed",
              retryCount: 1,
            });
          } else {
            // 処理中ステータスに更新
            logger.debug(`Mock analysis started for document: ${documentId}`);
            await this.documentUploadUseCase?.updateAnalysisResult({
              documentId: documentId as string,
              status: "PROCESSING",
            });

            // 少し待ってから完了ステータスに更新
            setTimeout(async () => {
              logger.debug(`Mock analysis completed for document: ${documentId}`);
              await this.documentUploadUseCase?.updateAnalysisResult({
                documentId: documentId as string,
                status: "COMPLETED",
                outputPath: `/mock/analysis/${documentId}`,
                summary: "Mock analysis completed successfully",
                title: title,
                imageBasePath: `mock/images/${documentId}/`,
              });
            }, this.processingDelay);
          }
        } catch (error) {
          console.error("Mock analysis update failed:", error);
        }
      }, 300); // Simulate some delay before processing
    }
  }

  /**
   * Set whether the analysis should fail (for testing error scenarios)
   */
  setShouldFail(shouldFail: boolean) {
    this.shouldFail = shouldFail;
  }

  /**
   * Set processing delay in milliseconds (for testing timing scenarios)
   */
  setProcessingDelay(delay: number) {
    this.processingDelay = delay;
  }

  /**
   * Get all enqueued jobs (for testing purposes)
   */
  getEnqueuedJobs() {
    return [...this.enqueuedJobs];
  }

  /**
   * Clear all enqueued jobs (for testing purposes)
   */
  clearJobs() {
    this.enqueuedJobs = [];
  }

  // 循環参照を避けるために、DocumentUploadUseCaseを設定するメソッドを提供
  public setDocumentUploadUseCase(documentUploadUseCase: DocumentUploadUseCase) {
    this.documentUploadUseCase = documentUploadUseCase;
  }
}
