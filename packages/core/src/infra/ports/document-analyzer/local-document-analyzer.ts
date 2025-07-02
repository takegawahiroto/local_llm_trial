import childProcess from "node:child_process";
import url from "node:url";
import { createLogger } from "@repo/shared";
import type { DocumentId } from "../../../domain/document/index.js";
import type { DocumentAnalysisQueue } from "../../../usecase/ports/index.js";

const logger = createLogger("LocalDocumentAnalysisQueue");

/**
 * Mock implementation of DocumentAnalysisQueue for testing
 */
export class LocalDocumentAnalysisQueue implements DocumentAnalysisQueue {
  private cwd: string;
  private bedrockRegion: string;
  private bedrockModelId: string;
  private s3Endpoint?: string;
  private internalApiBaseUrl: string;

  constructor(config: {
    cwd: string;
    s3Endpoint?: string;
    bedrockRegion: string;
    bedrockModelId: string;
    internalApiBaseUrl: string;
  }) {
    this.cwd = config.cwd;
    this.internalApiBaseUrl = config.internalApiBaseUrl;
    this.bedrockRegion = config.bedrockRegion;
    this.bedrockModelId = config.bedrockModelId;
    this.s3Endpoint = config.s3Endpoint;
  }

  async enqueue(documentId: DocumentId, filePath: string): Promise<void> {
    setTimeout(async () => {
      try {
        const outputPath = url.resolve(filePath, "./");
        logger.info(
          `Processing document with ID: ${documentId}, filePath: ${filePath}, outputPath: ${outputPath}`,
        );
        const proc = childProcess.spawn(
          "uv",
          [
            "run",
            "main.py",
            "--pdf_s3_path",
            filePath,
            "--output_s3_path",
            outputPath,
            "--document_id",
            documentId,
          ],
          {
            cwd: this.cwd,
            env: {
              ...process.env,
              AWS_CLAUDE_MODEL_SONNET: this.bedrockModelId,
              AWS_CLAUDE_REGION: this.bedrockRegion,
              S3_ENDPOINT_URL: this.s3Endpoint,
              INTERNAL_API_BASE_URL: this.internalApiBaseUrl,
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
        logger.info(`Successfully processed document with ID: ${documentId}`);
      } catch (error) {
        logger.error(`Failed to process document with ID: ${documentId}`, { error });
      }
    }, 1000); // Simulate some delay before processing
    return Promise.resolve();
  }
}
