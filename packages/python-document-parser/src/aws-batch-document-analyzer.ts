// NOTE:
// この実装はpythonに依存しないので、apps/apiに移動するれば、apps/apiの依存から
// python-document-parserを削除できる。dockerのビルドなどが問題になる場合は検討する

import { BatchClient, SubmitJobCommand } from "@aws-sdk/client-batch";
import type { AwsSdkSigV4AuthInputConfig } from "@aws-sdk/core";
import type { DocumentAnalysisQueue } from "@repo/core";

export interface AwsBatchConfig {
  jobQueue: string;
  jobDefinition: string;
  bedrockRegion: string;
  bedrockModelId: string;
  credentials: AwsSdkSigV4AuthInputConfig["credentials"];

  batchRegion?: string;
}

/**
 * AWS Batch implementation of DocumentAnalysisQueue
 */
export class AwsBatchDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private config: AwsBatchConfig;

  constructor(config: AwsBatchConfig) {
    this.config = config;
  }

  async enqueue(documentId: string, filePath: string): Promise<void> {
    const awsBatch = new BatchClient({
      region: this.config.batchRegion,
      credentials: this.config.credentials,
    });
    await awsBatch.send(
      new SubmitJobCommand({
        jobName: `document-analysis-${documentId}`,
        jobQueue: this.config.jobQueue,
        jobDefinition: this.config.jobDefinition,
        containerOverrides: {
          environment: [
            { name: "DOCUMENT_ID", value: documentId },
            { name: "PDF_S3_PATH", value: filePath },
            { name: "OUTPUT_S3_PATH", value: new URL(".", filePath).toString() },
            { name: "AWS_CLAUDE_REGION", value: this.config.bedrockRegion },
            { name: "AWS_CLAUDE_MODEL_SONNET", value: this.config.bedrockModelId },
          ],
        },
      }),
    );
  }
}
