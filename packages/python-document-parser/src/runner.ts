import { spawn } from "node:child_process";
import http from "node:http";
import { UpdateAnalysisResultInputSchema, type updateAnalysisResult } from "@repo/core";
import { type BoundedUsecase, createLogger } from "@repo/shared";
import z from "zod";
import { join } from "node:path";

const logger = createLogger("DocumentParserRunner");

export const runDocumentParserInputSchema = z.object({
  DOCUMENT_ID: z.string().min(1),
  PDF_S3_PATH: z.string().url(),
  OUTPUT_S3_PATH: z.string().url(),
  AWS_CLAUDE_REGION: z.string(),
  AWS_CLAUDE_MODEL_SONNET: z.string(),

  S3_ENDPOINT_URL: z.string().optional(),
});

export const runDocumentParser = async (
  updateAnalysisResultUsecese: BoundedUsecase<typeof updateAnalysisResult>,
  rawInput?: z.input<typeof runDocumentParserInputSchema>,
) => {
  const input = runDocumentParserInputSchema.parse({ ...process.env, ...rawInput });
  try {
    const port = 19000;
    logger.info("Starting internal api server for document parser");
    await runInternalServer(port, updateAnalysisResultUsecese);

    const env = {
      ...process.env,
      ...input,
      INTERNAL_API_BASE_URL: `http://localhost:${port}`,
    };

    logger.info("running document parser", { context: input });

    await new Promise((resolve, reject) => {
      const proc = spawn("uv", ["run", "main.py"], {
        cwd: join(import.meta.dirname, "..", "python"),
        env: env,
        stdio: "inherit",
      });
      proc.on("close", async (code) => {
        if (code !== 0) {
          reject(new Error(`Process exited with code ${code}.`));
        } else {
          resolve(code);
        }
      });
      proc.on("error", (error) => {
        logger.error("Failed to start document parser process", { error });
        reject(error);
      });
    });
    logger.info(`Successfully processed document with ID: ${input.DOCUMENT_ID}`);
  } catch (error) {
    logger.error(`Failed to process document with ID: ${input.DOCUMENT_ID}`, { error });
  }
};

export const runInternalServer = async (
  port: number,
  updateAnalysisResultUsecase: BoundedUsecase<typeof updateAnalysisResult>,
) => {
  const server = http.createServer(async (req, res) => {
    if (req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk.toString();
      });
      req.on("end", async () => {
        try {
          const input = UpdateAnalysisResultInputSchema.parse(JSON.parse(body));
          updateAnalysisResultUsecase({ input });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        } catch (error) {
          logger.error("Failed to parse input or update chat session status", { error });
          res.writeHead(400, { "Content-Type": "text/plain" });
          res.end("Bad Request");
          return;
        }
      });
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    }
  });
  server.listen(port, () => {
    logger.info(`Document parser server is running on port ${port}`);
  });
};
