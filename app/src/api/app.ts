import fs from "node:fs/promises";
import os from "node:os";

import { zValidator } from "@hono/zod-validator";
import { type DIContainer, defineDependency } from "@shared";
import { usecases as basicAuthUsecases } from "@shared/basicAuth/deps";
import { basicAuthMiddleware } from "@shared/basicAuth/hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import { documentMaxSize } from "@/domain/document";
import { useCases } from "@/usecase/deps";

export const azureSpeachConfig = defineDependency<{ apiKey: string; region: string }>(
  "azureSpeachConfig",
);

const basicAuthUserIdKey = "basic-user-id";

type Variables = {
  [basicAuthUserIdKey]: string;
};

export const createApp = async (container: DIContainer) => {
  const app = new Hono<{ Variables: Variables }>();

  const azureSpeachCondig = await container.resolve(azureSpeachConfig);

  const aiChatUseCase = await container.resolve(useCases.ChatWithAiUseCase);
  const documentManagementUseCase = await container.resolve(useCases.DocumentManagementUseCase);
  const documentUploadUseCase = await container.resolve(useCases.DocumentUploadUseCase);
  const basicAuthUseCase = await container.resolve(basicAuthUsecases.BasicAuthUseCase);

  return (
    app
      // middlewares
      .use(
        "*",
        basicAuthMiddleware({
          useCase: basicAuthUseCase,
        }),
      )
      .use("/api/*", cors())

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
          const correctedText = aiChatUseCase.correctText({
            message: c.req.valid("json").message,
            context: c.req.valid("json").context,
            userId: c.get(basicAuthUserIdKey),
          });
          return c.json({ correctedText });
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
      })
      .get("/api/chat/:session_id/ready", async (c) => {
        const isReady = await aiChatUseCase.checkChatPreparationStatus({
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

      // Document routes
      .get("/api/documents", async (c) => {
        const documents = documentManagementUseCase.listDocumentsByOwner(c.get(basicAuthUserIdKey));
        return c.json(documents);
      })
      .get("/api/documents/:document_id", async (c) => {
        const document_id = c.req.param("document_id");
        const userId = c.get(basicAuthUserIdKey);

        const document = await documentManagementUseCase.getDocumentById(document_id, userId);
        if (!document) {
          return c.json({ error: "Document not found" }, 404);
        }
        if (!document.analysisResult) {
          return c.json({ error: "Document analysis result not found" }, 404);
        }
        return c.json({ ...document.analysisResult });
      })
      .get("/api/documents/:document_id/images/*", async (_c) => {
        // TODO: Implement image retrieval logic
        throw new Error("Not implemented");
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
          });

          return c.json({ id: documentId });
        } finally {
          // Clean up temporary file
          try {
            await fs.rmdir(tempDir, { recursive: true });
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

      // Knowhow routes
      .get("/api/knowhows", async (_c) => {
        throw new Error("Not implemented");
      })
  );
};
