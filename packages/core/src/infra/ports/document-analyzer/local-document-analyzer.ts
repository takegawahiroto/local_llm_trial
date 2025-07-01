import childProcess from "node:child_process";
import url from "node:url";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentManagementUseCase } from "../../../usecase/document-manage.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("LocalDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class LocalDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private documentManagementUseCase: DocumentManagementUseCase;

  private cwd: string;
  private bedrockRegion: string;
  private bedrockModelId: string;
  private s3Endpoint?: string;
  private s3Client: S3Client;

  constructor(
    config: {
      cwd: string;
      s3Endpoint?: string;
      bedrockRegion: string;
      bedrockModelId: string;
    },
    documentManagementUseCase: DocumentManagementUseCase,
  ) {
    this.cwd = config.cwd;
    this.bedrockRegion = config.bedrockRegion;
    this.bedrockModelId = config.bedrockModelId;
    this.documentManagementUseCase = documentManagementUseCase;
    this.s3Endpoint = config.s3Endpoint;
    this.s3Client = new S3Client({
      endpoint: this.s3Endpoint,
      forcePathStyle: this.s3Endpoint ? true : undefined,
    });
  }

  async enqueue(documentId: DocumentId, filePath: string): Promise<void> {
    setTimeout(async () => {
      try {
        const outputPath = url.resolve(filePath, "../");
        const metadataPath = url.resolve(filePath, "../metadata.json");
        const proc = childProcess.spawn(
          "uv",
          [
            "run",
            "main.py",
            "--pdf_s3_path",
            filePath,
            "--output_s3_path",
            outputPath,
            "--metadata_s3_path",
            metadataPath,
          ],
          {
            cwd: this.cwd,
            env: {
              ...process.env,
              AWS_CLAUDE_MODEL_SONNET: this.bedrockModelId,
              AWS_CLAUDE_REGION: this.bedrockRegion,
              S3_ENDPOINT_URL: this.s3Endpoint,
            },
            stdio: "inherit", // Inherit stdio to see logs in the console
          },
        );
        await new Promise((resolve, reject) => {
          const id = setTimeout(() => {
            logger.error(`Process for document ID ${documentId} timed out.`);
            proc.kill("SIGKILL");
            reject(new Error("Process timed out."));
          }, 600000); // 10 minutes timeout
          proc.on("close", async (code) => {
            clearTimeout(id);
            if (code !== 0) {
              reject(new Error(`Process exited with code ${code}.`));
            } else {
              resolve(code);
            }
          });
        });

        const metadataContent = await this.s3Client.send(
          new GetObjectCommand({
            Bucket: metadataPath.split("/")[2],
            Key: metadataPath.split("/").slice(3).join("/"),
          }),
        );
        const metadata = JSON.parse((await metadataContent.Body?.transformToString()) || "{}");

        await this.documentManagementUseCase.updateAnalysisResult({
          documentId: documentId,
          result: {
            status: "COMPLETED",
            outputPath: outputPath,
            summary: metadata.summary,
            imageBasePath: metadata.image_base_path,
          },
        });
        logger.info(`Successfully processed document with ID: ${documentId}`);
      } catch (error) {
        logger.error(`Failed to process document with ID: ${documentId}`, { error });
        this.documentManagementUseCase.updateAnalysisResult({
          documentId: documentId,
          result: {
            status: "FAILED",
            errorMessage: `Document analysis failed with error: ${String(error)}`,
          },
        });
      }
    }, 1000); // Simulate some delay before processing
    return Promise.resolve();
  }
}
