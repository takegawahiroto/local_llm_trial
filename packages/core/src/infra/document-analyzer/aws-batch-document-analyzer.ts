import { BatchClient, SubmitJobCommand } from "@aws-sdk/client-batch";
import type { AwsSdkSigV4AuthInputConfig } from "@aws-sdk/core";
import type { DocumentAnalysisQueue } from "@repo/core";

export interface AwsBatchConfig {
  jobQueue: string;
  jobDefinition: string;
  batchRegion?: string;
  credentials: AwsSdkSigV4AuthInputConfig["credentials"];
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
        parameters: {
          args: JSON.stringify({
            document_id: documentId,
            pdf_s3_uri: filePath,
            output_s3_uri: new URL(".", filePath).toString(),
          }),
        },
      }),
    );
  }
}
