import childProcess from "node:child_process";
import url from "node:url";

import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentUploadUseCase } from "../../../usecase/document-upload.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("LocalDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class LocalDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private documentUploadUseCase: DocumentUploadUseCase | null = null;

  private cwd: string;
  private command: string;
  private bedrockRegion: string;
  private bedrockModelId: string;

  constructor(config: {
    cwd: string;
    command?: string;
    bedrockRegion: string;
    bedrockModelId: string;
  }) {
    this.cwd = config.cwd;
    this.command =
      config.command ?? "uv run main.py --pdf_s3_path %s --output_s3_path %s --metadata_s3_path %s";
    this.bedrockRegion = config.bedrockRegion;
    this.bedrockModelId = config.bedrockModelId;
  }

  setDocumentUploadUseCase(useCase: DocumentUploadUseCase): void {
    this.documentUploadUseCase = useCase;
  }

  async enqueue(documentId: DocumentId, filePath: string, title: string): Promise<void> {
    if (!this.documentUploadUseCase) {
      throw new Error(
        "DocumentUploadUseCase is not set. Please set it before enqueueing documents.",
      );
    }

    logger.info(`Enqueuing document with ID: ${documentId}`);
    try {
      const outputPath = url.resolve(filePath, "../");
      const metadataPath = url.resolve(filePath, "../metadata.json");
      const proc = childProcess.spawn(
        this.command
          .replace("%s", title)
          .replace("%s", filePath)
          .replace("%s", outputPath)
          .replace("%s", metadataPath),
        {
          cwd: this.cwd,
          env: {
            AWS_CLAUDE_MODEL_SONNET: this.bedrockModelId,
            AWS_CLAUDE_REGION: this.bedrockRegion,
          },
        },
      );
      await new Promise((resolve, reject) => {
        proc.on("close", (code) => {
          if (code !== 0) {
            reject(code);
          } else {
            resolve(code);
          }
        });
      });

      await this.documentUploadUseCase.updateAnalysisResult({
        status: "COMPLETED",
        documentId: documentId,
        outputPath: outputPath,
        summary: "Document analysis completed successfully",
        title: title,
        imageBasePath: `images/${documentId}/`,
      });
      logger.info(`Successfully processed document with ID: ${documentId}`);
    } catch (error) {
      logger.error(`Failed to process document with ID: ${documentId}`, { error });
      this.documentUploadUseCase.updateAnalysisResult({
        status: "FAILED",
        documentId: documentId,
        errorMessage: `Document analysis failed with error: ${String(error)}`,
      });
    }
  }
}
