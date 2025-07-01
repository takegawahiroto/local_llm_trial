import fs from "node:fs/promises";
import os from "node:os";
import { zValidator } from "@hono/zod-validator";
import type { BasicAuthUseCase } from "@repo/basic-auth";
import {
  type BasicAuthVariables,
  basicAuthMiddleware,
  basicAuthUserIdKey,
} from "@repo/basic-auth/hono";
import {
  type ChatSessionUseCase,
  type ChatWithAIUseCase,
  type DocumentManagementUseCase,
  type DocumentUploadUseCase,
  documentMaxSize,
} from "@repo/core";
import { createLogger } from "@repo/shared";

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger as loggerMiddleware } from "hono/logger";
import { z } from "zod";

const logger = createLogger("api");

export type AzureSpeachConfig = {
  apiKey: string;
  region: string;
};

export type App = Awaited<ReturnType<typeof createApp>>;

export const createApp = async (
  useCases: {
    chatWithAIUseCase: ChatWithAIUseCase;
    chatSessionUseCase: ChatSessionUseCase;
    documentManagementUseCase: DocumentManagementUseCase;
    documentUploadUseCase: DocumentUploadUseCase;
    basicAuthUseCase: BasicAuthUseCase;
  },
  speechConfig: AzureSpeachConfig,
) => {
  const app = new Hono<{ Variables: BasicAuthVariables }>();

  const azureSpeachCondig = speechConfig;

  const aiChatUseCase = useCases.chatWithAIUseCase;
  const documentManagementUseCase = useCases.documentManagementUseCase;
  const documentUploadUseCase = useCases.documentUploadUseCase;
  const basicAuthUseCase = useCases.basicAuthUseCase;
  const chatSessionUseCase = useCases.chatSessionUseCase;

  return (
    app
      // middlewares
      .use(loggerMiddleware())
      .use(async (_c, next) => {
        try {
          await next();
        } catch (err) {
          logger.error("Unhandled error in middleware", { error: err });
          throw err;
        }
      })
      .onError((err, c) => {
        if (err instanceof HTTPException) {
          return err.getResponse();
        }
        logger.error("Unhandled error in API", {
          error: err,
          context: { path: c.req.path, method: c.req.method },
        });
        return c.json({ error: "Internal server error" }, 500);
      })
      .use("/api/*", cors())
      .use("/api/*", basicAuthMiddleware({ useCase: basicAuthUseCase }))
      .use("/", basicAuthMiddleware({ useCase: basicAuthUseCase }))

      // Azure speech token route
      .get("/api/speach-token", async (c) => {
        const headers = {
          "Ocp-Apim-Subscription-Key": azureSpeachCondig.apiKey,
          "Content-Type": "application/x-www-form-urlencoded",
        };
        const res = await fetch(
          `https://${azureSpeachCondig.region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
          {
            headers,
          },
        );
        const token = await res.text();
        return c.json({
          token,
          region: azureSpeachCondig.region,
        });
      })

      // Health check
      .get("/health", (c) => {
        return c.json({ status: "ok" });
      })

      // Chat routes
      .post(
        "/api/chat/correct-transcription",
        zValidator(
          "json",
          z.object({
            message: z.string().min(1, "Message is required"),
            context: z.object({
              lastMessages: z.string().array(),
              documentContent: z.string(),
            }),
          }),
        ),
        async (c) => {
          const correctedText = await aiChatUseCase.correctText({
            message: c.req.valid("json").message,
            context: c.req.valid("json").context,
            userId: c.get(basicAuthUserIdKey),
          });
          return c.json({ correctedText });
        },
      )
      .post(
        "/api/chat/open",
        zValidator(
          "json",
          z.object({
            documentId: z.string().min(1, "Document ID is required"),
          }),
        ),
        async (c) => {
          const sessionId = await chatSessionUseCase.getOrCreateChatSession({
            userId: c.get(basicAuthUserIdKey),
            documentId: c.req.valid("json").documentId,
          });
          return c.json({ sessionId });
        },
      )
      .post(
        "/api/chat/:session_id",
        zValidator(
          "json",
          z.object({
            message: z.string(),
          }),
        ),
        async (c) => {
          const message = await aiChatUseCase.sendMessage({
            sessionId: c.req.param("session_id"),
            userId: c.get(basicAuthUserIdKey),
            humanMessage: c.req.valid("json").message,
          });
          return c.json({ message });
        },
      )

      .get("/api/chat/:session_id/download", async (c) => {
        const summary = await aiChatUseCase.getChatSummary({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json(summary);
      })

      .post("/api/chat/:session_id/prepare", async (c) => {
        await aiChatUseCase.prepareChatSession({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json({ status: "prepared" });
      })
      .get("/api/chat/:session_id/ready", async (c) => {
        const isReady = await aiChatUseCase.checkChatPreparationStatus({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json({ ready: isReady });
      })
      .get("/api/chat/:session_id/dialogue-planner-ready", async (c) => {
        const isReady = await aiChatUseCase.checkDialoguePlannerChatReady({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json({ ready: isReady });
      })

      .post(
        "/api/chat/:session_id/select-page",
        zValidator(
          "json",
          z.object({
            page_number: z.number().int().min(1),
          }),
        ),
        async (c) => {
          await aiChatUseCase.selectPage({
            sessionId: c.req.param("session_id"),
            userId: c.get(basicAuthUserIdKey),
            pageNumber: c.req.valid("json").page_number,
          });

          return c.json({ success: true });
        },
      )
      .get("/api/chat/:session_id/selectable-pages", async (c) => {
        const pages = await aiChatUseCase.getSelectablePages({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json({
          pages: pages,
        });
      })
      .get("/api/chat/:session_id/document", async (c) => {
        const document = await aiChatUseCase.getPageContent({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        if (!document) {
          return c.json({ error: "Document not found" }, 404);
        }
        return c.json(document);
      })

      // Document routes
      .get("/api/documents", async (c) => {
        try {
          const userId = c.get(basicAuthUserIdKey);
          const documents = await documentManagementUseCase.listDocumentsByOwner(userId);
          logger.info("Listing documents for user:", { context: { documents } });
          return c.json({ documents });
        } catch (error) {
          console.error("Error in /api/documents:", error);
          return c.json({ error: "Internal server error" }, 500);
        }
      })
      .get("/api/documents/:document_id", async (c) => {
        const document_id = c.req.param("document_id");
        const userId = c.get(basicAuthUserIdKey);

        const document = await documentManagementUseCase.getDocumentById(document_id, userId);
        if (!document) {
          return c.json({ error: "Document not found" }, 404);
        }
        return c.json(document);
      })
      .get("/api/documents/:document_id/images/*", async (c) => {
        const documentId = c.req.param("document_id");
        const imagePath = c.req.param("*");
        const userId = c.get(basicAuthUserIdKey);

        if (!imagePath) {
          return c.json({ error: "Image path is required" }, 400);
        }

        try {
          const clientETag = c.req.header("If-None-Match");
          const imageResult = await documentManagementUseCase.getDocumentImage(
            documentId,
            imagePath,
            userId,
            clientETag,
          );

          if (imageResult === null) {
            return c.body(null, { status: 304 });
          }

          const headers: Record<string, string> = {
            "Content-Type": imageResult.mimeType,
            "Cache-Control": "public, max-age=31536000",
            "Content-Disposition": `inline; filename="${imageResult.fileName}"`,
          };

          if (imageResult.fileSize) {
            headers["Content-Length"] = imageResult.fileSize.toString();
          }

          if (imageResult.etag) {
            headers.ETag = `"${imageResult.etag}"`;
          }

          if (imageResult.lastModified) {
            headers["Last-Modified"] = imageResult.lastModified.toUTCString();
          }

          return c.body(imageResult.stream, { headers });
        } catch (error: unknown) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes("Document not found")) {
            return c.json({ error: "Document not found" }, 404);
          }
          if (errorMessage.includes("Image not found")) {
            return c.json({ error: "Image not found" }, 404);
          }
          logger.error("Error serving image:", { context: { documentId, imagePath }, error });
          return c.json({ error: "Internal server error" }, 500);
        }
      })
      .post("/api/documents/upload", bodyLimit({ maxSize: documentMaxSize }), async (c) => {
        const formData = await c.req.formData();
        const userId = c.get(basicAuthUserIdKey);

        const title = formData.get("title") as string;
        const file = formData.get("file") as File;

        if (!title || !file) {
          return c.json({ error: "Missing required fields" }, 400);
        }
        const tempDir = await fs.mkdtemp(`${os.tmpdir()}/document-upload-`);
        const filePath = `${tempDir}/document.pdf`;

        try {
          const data = await file.arrayBuffer();
          await fs.writeFile(filePath, Buffer.from(data));
          const documentId = await documentUploadUseCase.uploadDocument({
            ownerId: userId,
            tempLocalFilePath: filePath,
            title,
          });

          return c.json({ id: documentId });
        } finally {
          // Clean up temporary file
          try {
            await fs.rm(tempDir, { recursive: true });
          } catch (cleanupError) {
            console.error("Failed to clean up temporary file:", cleanupError);
          }
        }
      })
      .delete("/api/documents/:document_id", async (c) => {
        await documentManagementUseCase.deleteDocumentById(
          c.req.param("document_id"),
          c.get(basicAuthUserIdKey),
        );
        return c.json({ success: true });
      })

      // internal
      .post(
        "/internal/update-document-status",
        zValidator(
          "json",
          z.object({
            documentId: z.string().min(1, "Document ID is required"),
            result: z.union([
              z.object({
                status: z.literal("COMPLETED"),
                summary: z.string().min(1, "Summary is required"),
                outputPath: z.string().min(1, "Output path is required"),
                imageBasePath: z.string().min(1, "Image base path is required"),
              }),
              z.object({
                status: z.literal("FaILED"),
                errorMessage: z.string(),
              }),
            ]),
          }),
        ),
        async (c) => {
          const { documentId, result } = c.req.valid("json");
          const userId = c.get(basicAuthUserIdKey);

          try {
            if (result.status === "COMPLETED") {
              await documentManagementUseCase.updateAnalysisResult({
                documentId,
                status: "COMPLETED",
                outputPath: result.outputPath,
                summary: result.summary,
                imageBasePath: result.imageBasePath,
              });
            } else {
              await documentManagementUseCase.updateAnalysisResult({
                documentId,
                status: "FAILED",
                errorMessage: result.errorMessage,
              });
            }
            return c.json({ success: true });
          } catch (error) {
            logger.error("Failed to update document status", {
              error,
              context: { documentId, userId },
            });
            return c.json({ error: "Failed to update document status" }, 500);
          }
        },
      )

      // Knowhow routes
      .get("/api/knowhows", async (c) => {
        return c.json([]);
      })
  );
};
