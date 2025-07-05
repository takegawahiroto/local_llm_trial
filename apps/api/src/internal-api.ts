import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

export const createInternalApi = () => {
  const app = new OpenAPIHono();

  // Internal API schemas
  const UpdateAnalysisResultSchema = z.object({
    documentId: z.string(),
    status: z.enum(["processing", "completed", "failed"]),
    outputJsonPath: z.string().optional(),
    imageBasePath: z.string().optional(),
    error: z.string().optional(),
  });

  // Routes
  const updateAnalysisResultRoute = createRoute({
    method: "post",
    path: "/internal/analysis/update",
    request: {
      body: {
        content: {
          "application/json": {
            schema: UpdateAnalysisResultSchema,
          },
        },
      },
    },
    responses: {
      200: {
        content: {
          "application/json": {
            schema: z.object({
              success: z.boolean(),
            }),
          },
        },
        description: "Analysis result updated successfully",
      },
      500: {
        content: {
          "application/json": {
            schema: z.object({
              error: z.string(),
            }),
          },
        },
        description: "Bad request",
      },
    },
  });

  app.openapi(updateAnalysisResultRoute, async (c) => {
    try {
      const body = c.req.valid("json");
      // TODO: Implement update analysis result logic
      console.log("Received analysis update:", body);
      return c.json({ success: true }, 200);
    } catch (_error) {
      return c.json({ error: "Failed to update analysis result" }, 500);
    }
  });

  // Health check
  app.get("/health", (c) => c.json({ status: "ok" }));

  // OpenAPI documentation
  app.doc("/openapi.json", {
    openapi: "3.0.0",
    info: {
      version: "1.0.0",
      title: "Internal API",
      description: "Internal API for communication between Node.js and Python services",
    },
  });

  return app;
};
