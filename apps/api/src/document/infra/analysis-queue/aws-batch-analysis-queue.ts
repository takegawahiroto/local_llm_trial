import { BatchClient, SubmitJobCommand } from "@aws-sdk/client-batch";
import type { DocumentId } from "../../domain/document-model";
import type { DocumentAnalysisQueue } from "../../usecase/document-upload-usecase";

export interface AwsBatchAnalysisQueueConfig {
  jobDefinitionName: string;
  jobQueueName: string;
  region?: string;
}

export class AwsBatchAnalysisQueue implements DocumentAnalysisQueue {
  private readonly batchClient: BatchClient;
  private readonly jobDefinitionName: string;
  private readonly jobQueueName: string;

  constructor(config: AwsBatchAnalysisQueueConfig) {
    this.batchClient = new BatchClient({ region: config.region });
    this.jobDefinitionName = config.jobDefinitionName;
    this.jobQueueName = config.jobQueueName;
  }

  async enqueue(documentId: DocumentId, filePath: string): Promise<void> {
    const command = new SubmitJobCommand({
      jobName: `document-analysis-${documentId}`,
      jobQueue: this.jobQueueName,
      jobDefinition: this.jobDefinitionName,
      parameters: {
        documentId: documentId.toString(),
        filePath,
      },
    });

    await this.batchClient.send(command);
  }
}