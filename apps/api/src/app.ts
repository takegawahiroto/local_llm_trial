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
  CorrectTextInputSchema,
  CreateChatSessionInputSchema,
  DocumentAnalysisUpdateSchema,
  type DocumentManagementUseCase,
  type DocumentUploadUseCase,
  documentMaxSize,
  SelectPageInputSchema,
  SendMessageInputSchema,
  UpdateChatSessionStatusInputSchema,
  UpdateUserInputSchema,
  type UserProfileUseCase,
} from "@repo/core";
import { createLogger } from "@repo/shared";

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger as loggerMiddleware } from "hono/logger";

const logger = createLogger("api");

export type AzureSpeachConfig = {
  apiKey: string;
  region: string;
};

export type App = Awaited<ReturnType<typeof createApp>>;

export const createApp = async (
  useCases: {
    userProfileUseCase: UserProfileUseCase;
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
  const userProfileUseCase = useCases.userProfileUseCase;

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

      // Health check
      .get("/health", (c) => {
        return c.json({ status: "ok" });
      })

      // Azure speech token route
      .get("/api/speach-token", async (c) => {
        const headers = {
          "Ocp-Apim-Subscription-Key": azureSpeachCondig.apiKey,
          "Content-Type": "application/x-www-form-urlencoded",
        };
        const url = `https://${azureSpeachCondig.region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`;
        const res = await fetch(url, { headers, method: "POST" });
        const token = await res.text();
        return c.json({
          token,
          region: azureSpeachCondig.region,
        });
      })

      // user route
      .post(
        "/api/user/register",
        zValidator("json", UpdateUserInputSchema.omit({ id: true })),
        async (c) => {
          const input = c.req.valid("json");
          const userId = c.get(basicAuthUserIdKey);
          await userProfileUseCase.upsertUser({ id: userId, ...input });
          return c.json({ userId });
        },
      )
      .get("/api/user", async (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const user = await userProfileUseCase.getUser({ userId });
        if (!user) {
          return c.json({ error: "User not found" }, 404);
        }
        return c.json(user);
      })

      // chat routes
      .post(
        "/api/chat/correct-transcription",
        zValidator("json", CorrectTextInputSchema.omit({ userId: true })),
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
        zValidator("json", CreateChatSessionInputSchema.omit({ userId: true })),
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
        zValidator("json", SendMessageInputSchema.omit({ sessionId: true, userId: true })),
        async (c) => {
          const message = await aiChatUseCase.sendMessage({
            sessionId: c.req.param("session_id"),
            userId: c.get(basicAuthUserIdKey),
            humanMessage: c.req.valid("json").humanMessage,
            isFirstMessage: c.req.valid("json").isFirstMessage,
          });
          return c.json({ message });
        },
      )

      .get("/api/chat/:session_id/download", async (c) => {
        const summary = await aiChatUseCase.getChatSummary({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        return c.text(summary);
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

      .get("/api/chat/:session_id/document", async (c) => {
        const document = await aiChatUseCase.getPageContent({
          sessionId: c.req.param("session_id"),
          userId: c.get(basicAuthUserIdKey),
        });
        if (!document) {
          throw new HTTPException(404, { message: "Document not found" });
        }
        return c.json(document);
      })
      // select page route
      .post(
        "/api/select-page/:document_id",
        zValidator("json", SelectPageInputSchema.omit({ sessionId: true, userId: true })),
        async (c) => {
          // TODO: domain serviceに切り出してusecaseを1つにまとめる
          const sessionId = await chatSessionUseCase.getOrCreateChatSession({
            userId: c.get(basicAuthUserIdKey),
            documentId: c.req.param("document_id"),
          });
          await aiChatUseCase.selectPage({
            sessionId: sessionId,
            userId: c.get(basicAuthUserIdKey),
            pageNumber: c.req.valid("json").pageNumber,
          });
          await chatSessionUseCase.updateChatSessionStatus({
            sessionId: sessionId,
            status: "PROCESSING",
          });
          return c.json({ success: true });
        },
      )
      .get("/api/select-page/:document_id", async (c) => {
        const sessionId = await chatSessionUseCase.getOrCreateChatSession({
          userId: c.get(basicAuthUserIdKey),
          documentId: c.req.param("document_id"),
        });
        const res = await aiChatUseCase.getSelectablePages({
          sessionId: sessionId,
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json(res);
      })
      .get("/api/select-page/:document_id/status", async (c) => {
        const sessionId = await chatSessionUseCase.getOrCreateChatSession({
          userId: c.get(basicAuthUserIdKey),
          documentId: c.req.param("document_id"),
        });
        const res = await aiChatUseCase.checkDialoguePlannerChatReady({
          sessionId: sessionId,
          userId: c.get(basicAuthUserIdKey),
        });
        return c.json(res);
      })
      // session routes
      .get("/api/sessions", async (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const sessions = await chatSessionUseCase.getUserActiveSessions({ userId });
        return c.json({ sessions });
      })

      // Document routes
      .get("/api/documents", async (c) => {
        try {
          const userId = c.get(basicAuthUserIdKey);
          const documents = await documentManagementUseCase.listDocumentsByOwner({
            ownerId: userId,
          });
          return c.json({ documents });
        } catch (error) {
          console.error("Error in /api/documents:", error);
          return c.json({ error: "Internal server error" }, 500);
        }
      })
      .get("/api/documents/:document_id", async (c) => {
        const document_id = c.req.param("document_id");
        const userId = c.get(basicAuthUserIdKey);

        const document = await documentManagementUseCase.getDocumentById({
          documentId: document_id,
          requestUserId: userId,
        });
        if (!document) {
          return c.json({ error: "Document not found" }, 404);
        }
        return c.json(document);
      })
      .get("/api/documents/:document_id/images/:filename{.+}", async (c) => {
        const documentId = c.req.param("document_id");
        const imagePath = c.req.param("filename");
        const userId = c.get(basicAuthUserIdKey);

        if (!imagePath) {
          return c.json({ error: "Image path is required" }, 400);
        }

        try {
          const clientETag = c.req.header("If-None-Match");
          const imageResult = await documentManagementUseCase.getDocumentImage({
            documentId,
            imagePath,
            userId,
            clientETag,
          });

          if (imageResult === null) {
            return c.body(null, { status: 304 });
          }

          const headers: Record<string, string> = {
            "Content-Type": imageResult.mimeType,
            "Cache-Control": "max-age=0, no-cache",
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
        await documentManagementUseCase.deleteDocumentById({
          documentId: c.req.param("document_id"),
          requestUserId: c.get(basicAuthUserIdKey),
        });
        return c.json({ success: true });
      })

      // internal
      .post(
        "/internal/update-document-status",
        zValidator("json", DocumentAnalysisUpdateSchema),
        async (c) => {
          const input = c.req.valid("json");
          await documentManagementUseCase.updateAnalysisResult(input);
          return c.json({ success: true });
        },
      )
      .post(
        "/internal/update-session-status",
        zValidator("json", UpdateChatSessionStatusInputSchema),
        async (c) => {
          const input = c.req.valid("json");
          await chatSessionUseCase.updateChatSessionStatus({
            sessionId: input.sessionId,
            status: input.status,
          });
        },
      )

      // Knowhow routes
      .get("/api/knowhows", async (c) => {
        return c.json([]);
      })
  );
};
