import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentManagementUseCase } from "../../../usecase/document-manage.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("MockDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class MockDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private enqueuedJobs: Array<{ documentId: DocumentId; filePath: string }> = [];
  private documentManagementUseCase: DocumentManagementUseCase;
  private shouldFail = false;
  private processingDelay = 0;
  private enabled = false;

  constructor(documentManagementUseCase: DocumentManagementUseCase) {
    // テスト用途でdocumentManagementUseCaseが後から設定される場合があるため、オプショナルにする
    this.documentManagementUseCase = documentManagementUseCase;
  }

  enable() {
    this.enabled = true;
  }

  async enqueue(documentId: DocumentId, filePath: string): Promise<void> {
    this.enqueuedJobs.push({ documentId, filePath });

    if (this.enabled) {
      setTimeout(async () => {
        try {
          if (this.shouldFail) {
            logger.debug(`Mock analysis will fail for document: ${documentId}`);
            await this.documentManagementUseCase?.updateAnalysisResult({
              documentId: documentId as string,
              result: {
                status: "FAILED",
                errorMessage: "Mock analysis failed",
              },
            });
          } else {
            // 処理中ステータスに更新
            logger.debug(`Mock analysis started for document: ${documentId}`);
            // PROCESSING状態には直接設定しない（DocumentAnalysisUpdateInputでは未対応）
            // await this.documentManagementUseCase?.updateAnalysisResult({
            //   documentId: documentId as string,
            //   result: {
            //     status: "PROCESSING",
            //   },
            // });

            // 少し待ってから完了ステータスに更新
            setTimeout(async () => {
              logger.debug(`Mock analysis completed for document: ${documentId}`);
              await this.documentManagementUseCase?.updateAnalysisResult({
                documentId: documentId as string,
                result: {
                  status: "COMPLETED",
                  outputJsonPath: `/mock/analysis/${documentId}`,
                  summary: "Mock analysis completed successfully",
                  imageBasePath: `mock/images/${documentId}/`,
                },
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

  // テスト用にDocumentManagementUseCaseを設定するメソッド
  public setDocumentManagementUseCase(documentManagementUseCase: DocumentManagementUseCase) {
    this.documentManagementUseCase = documentManagementUseCase;
  }
}
