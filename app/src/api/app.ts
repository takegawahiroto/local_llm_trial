import fs from "node:fs/promises";
import os from "node:os";

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { cors } from "hono/cors";
import { basicAuth } from "hono/basic-auth";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import { chatMessageUseCaseProvider, chatContextUseCaseProvider } from "@core/chat";
import {
  DocumentId,
  documentManagementUseCaseProvider,
  documentMaxSize,
  documentUploadUseCaseProvider,
} from "@core/document";
import { UserId, userUseCaseProvider } from "@core/user";
import { defineDependency, type DIContainer } from "@core/shared";

export const azureSpeachConfig = defineDependency<{ apiKey: string; region: string }>(
  "azureSpeachConfig",
);

const basicAuthUserIdKey = "basic-user-id";

type Variables = {
  [basicAuthUserIdKey]: UserId;
};

export const createApp = async (container: DIContainer) => {
  const app = new Hono<{ Variables: Variables }>();

  const azureSpeachCondig = await container.resolve(azureSpeachConfig);

  const userUseCase = await container.resolve(userUseCaseProvider);
  const chatMessageUseCase = await container.resolve(chatMessageUseCaseProvider);
  const chatContextUseCase = await container.resolve(chatContextUseCaseProvider);
  const documentManagementUseCase = await container.resolve(documentManagementUseCaseProvider);
  const documentUploadUseCase = await container.resolve(documentUploadUseCaseProvider);

  return (
    app
      // middlewares
      .use(
        "*",
        basicAuth({
          verifyUser: async (username, password, c) => {
            const r = await userUseCase.authenticateUser(username, password);
            if (r.isAuthenticated && r.userId) {
              c.set(basicAuthUserIdKey, UserId.fromString(r.userId)); // Set user ID in context
              return true;
            }
            return false;
          },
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
          const correctedText = chatMessageUseCase.correctMessage({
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
          const body = c.req.valid("json");
          const userId = c.get(basicAuthUserIdKey);

          const message = await chatMessageUseCase.sendMessage({
            sessionId: c.req.param("session_id"),
            userId: userId,
            humanMessage: body.message,
          });
          return c.json({ message });
        },
      )

      .get("/api/chat/:session_id/download", async (c) => {
        throw new Error("Not implemented");
      })

      .post("/api/chat/:session_id/prepare", async (c) => {
        throw new Error("Not implemented");
      })
      .get("/api/chat/:session_id/ready", async (c) => {
        throw new Error("Not implemented");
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
          await chatContextUseCase.selectPage({
            sessionId: c.req.param("session_id"),
            userId: c.get(basicAuthUserIdKey),
            pageNumber: c.req.valid("json").page_number,
          });

          return c.json({ success: true });
        },
      )
      .get("/api/chat/:session_id/selectable-pages", async (c) => {
        const userId = c.get(basicAuthUserIdKey);

        const pages = await chatContextUseCase.getSelectablePages({
          sessionId: c.req.param("session_id"),
          userId: userId,
        });

        return c.json({
          pages: pages,
        });
      })

      // Document routes
      .get("/api/documents", async (c) => {
        const userId = c.get(basicAuthUserIdKey);
        const documents = documentManagementUseCase.listDocumentsByOwner(userId);
        return c.json(documents);
      })
      .get("/api/documents/:document_id", async (c) => {
        const document_id = c.req.param("document_id");
        const userId = c.get(basicAuthUserIdKey);

        const document = await documentManagementUseCase.getDocumentById(
          DocumentId.fromString(document_id),
          userId,
        );
        if (!document) {
          return c.json({ error: "Document not found" }, 404);
        }
        if (!document.analysisResult) {
          return c.json({ error: "Document analysis result not found" }, 404);
        }
        return c.json({ ...document.analysisResult });
      })
      .get("/api/documents/:document_id/images/*", async (c) => {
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
        const docUseCase = await container.resolve(documentManagementUseCaseProvider);
        const { document_id } = c.req.param();
        const userId = c.get(basicAuthUserIdKey);

        await docUseCase.deleteDocumentById(DocumentId.fromString(document_id), userId);
        return c.json({ success: true });
      })

      // Knowhow routes
      .get("/api/knowhows", async (c) => {
        throw new Error("Not implemented");
      })
  );
};
