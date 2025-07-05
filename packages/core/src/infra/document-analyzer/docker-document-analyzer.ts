import { spawn } from "node:child_process";
import http from "node:http";
import type { DocumentAnalysisQueue, updateAnalysisResult } from "@repo/core";
import { UpdateAnalysisResultInputSchema } from "@repo/core";
import type { BoundedUsecase } from "@repo/shared";
import { createLogger } from "@repo/shared";

const logger = createLogger("DockerDocumentAnalysisQueue");

export interface DockerDocumentAnalysisQueueConfig {
  s3Endpoint?: string;
  bedrockRegion: string;
  bedrockModelId: string;
  updateAnalysisResultUsecase: BoundedUsecase<typeof updateAnalysisResult>;
  dockerImage?: string;
}

/**
 * Docker implementation of DocumentAnalysisQueue
 */
export class DockerDocumentAnalysisQueue implements DocumentAnalysisQueue {
  constructor(private config: DockerDocumentAnalysisQueueConfig) {}

  async enqueue(documentId: string, filePath: string): Promise<void> {
    // Start internal server to receive callbacks
    const port = await this.startInternalServer();

    const dockerImage = this.config.dockerImage || "document-parser";
    const env = [
      `DOCUMENT_ID=${documentId}`,
      `PDF_S3_PATH=${filePath}`,
      `OUTPUT_S3_PATH=${new URL(".", filePath).toString()}`,
      `AWS_CLAUDE_MODEL_SONNET=${this.config.bedrockModelId}`,
      `AWS_CLAUDE_REGION=${this.config.bedrockRegion}`,
      `INTERNAL_API_BASE_URL=http://host.docker.internal:${port}`,
    ];

    if (this.config.s3Endpoint) {
      env.push(`S3_ENDPOINT_URL=${this.config.s3Endpoint}`);
    }

    const args = ["run", "--rm", "--network=host", ...env.flatMap((e) => ["-e", e]), dockerImage];

    logger.info("Starting document parser container", { context: { documentId, dockerImage } });

    return new Promise((resolve, reject) => {
      const proc = spawn("docker", args, {
        stdio: "inherit",
      });

      proc.on("close", (code) => {
        if (code === 0) {
          logger.info("Document parser completed successfully", { context: { documentId } });
          resolve();
        } else {
          logger.error("Document parser failed", { context: { documentId, code } });
          reject(new Error(`Document parser exited with code ${code}`));
        }
      });

      proc.on("error", (error) => {
        logger.error("Failed to start document parser", { context: { documentId }, error });
        reject(error);
      });
    });
  }

  private async startInternalServer(): Promise<number> {
    const server = http.createServer(async (req, res) => {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });
        req.on("end", async () => {
          try {
            const input = UpdateAnalysisResultInputSchema.parse(JSON.parse(body));
            await this.config.updateAnalysisResultUsecase({ input });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true }));
          } catch (error) {
            logger.error("Failed to update analysis result", { error });
            res.writeHead(400, { "Content-Type": "text/plain" });
            res.end("Bad Request");
          }
        });
      } else {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found");
      }
    });

    return new Promise((resolve) => {
      server.listen(0, () => {
        const address = server.address();
        const port = address && typeof address === "object" ? address.port : 0;
        logger.info(`Document parser internal server running on port ${port}`);
        resolve(port || 0);
      });
    });
  }
}
