import type { DocumentAnalysisQueue, updateAnalysisResult } from "@repo/core";
import type { BoundedUsecase } from "@repo/shared";

import { runDocumentParser } from "./runner.js";

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class LocalDocumentAnalysisQueue implements DocumentAnalysisQueue {
  constructor(
    private config: {
      s3Endpoint?: string;
      bedrockRegion: string;
      bedrockModelId: string;
      updateAnalysisResultUsecese: BoundedUsecase<typeof updateAnalysisResult>;
    },
  ) {}

  async enqueue(documentId: string, filePath: string): Promise<void> {
    setTimeout(async () => {
      await runDocumentParser(this.config.updateAnalysisResultUsecese, {
        DOCUMENT_ID: documentId,
        PDF_S3_PATH: filePath,
        OUTPUT_S3_PATH: new URL(".", filePath).toString(),
        AWS_CLAUDE_MODEL_SONNET: this.config.bedrockModelId,
        AWS_CLAUDE_REGION: this.config.bedrockRegion,
        S3_ENDPOINT_URL: this.config.s3Endpoint,
      });
    }, 1000); // Simulate some delay before processing
    return Promise.resolve();
  }
}
