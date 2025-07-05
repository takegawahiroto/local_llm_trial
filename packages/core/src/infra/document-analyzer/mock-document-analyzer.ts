import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("MockDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class MockDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private enqueuedJobs: Array<{ documentId: DocumentId; filePath: string }> = [];
  private shouldFail = false;

  async enqueue(documentId: DocumentId, filePath: string): Promise<void> {
    if (this.shouldFail) {
      logger.error(`Failed to enqueue document ${documentId} for analysis`);
      throw new Error("Mock failure for testing");
    }
    this.enqueuedJobs.push({ documentId, filePath });
  }

  /**
   * Set whether the analysis should fail (for testing error scenarios)
   */
  setShouldFail(shouldFail: boolean) {
    this.shouldFail = shouldFail;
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
}
